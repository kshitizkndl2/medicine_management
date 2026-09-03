from decimal import Decimal

from fastapi.testclient import TestClient

from app.core.rate_limit import LoginRateLimiter
from app.main import app
from app.services.queries import history_list_number


def login(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/api/auth/login",
        json={"username": "admin", "password": "Admin123!"},
    )
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def medicine_payload(code: str, name: str) -> dict:
    return {
        "code": code,
        "generic_name": name,
        "brand_name": None,
        "strength": "10 mg",
        "base_uom": "tablet",
        "reorder_level": 5,
        "sale_price": 10,
        "cold_chain_required": False,
        "min_temperature_c": None,
        "max_temperature_c": None,
    }


def test_history_lists_contain_90_records() -> None:
    assert history_list_number(1) == 1
    assert history_list_number(90) == 1
    assert history_list_number(91) == 2
    assert history_list_number(180) == 2
    assert history_list_number(181) == 3


async def test_login_rate_limiter_blocks_and_can_be_cleared() -> None:
    limiter = LoginRateLimiter(attempts=2, window_seconds=60)
    key = limiter.key("127.0.0.1", "admin")
    assert await limiter.register(key) is None
    assert await limiter.register(key) is None
    assert await limiter.register(key) is not None
    await limiter.clear(key)
    assert await limiter.register(key) is None


def test_only_admin_can_sign_in_and_admin_has_every_workflow() -> None:
    with TestClient(app) as client:
        login_response = client.post(
            "/api/auth/login",
            json={"username": "admin", "password": "Admin123!"},
        )
        assert login_response.status_code == 200
        assert login_response.json()["user"]["role"] == "admin"
        assert set(login_response.json()["user"]["permissions"]) == {
            "dashboard.read",
            "inventory.read",
            "inventory.manage",
            "sales.read",
            "sales.create",
            "audit.read",
        }
        admin = {"Authorization": f"Bearer {login_response.json()['access_token']}"}
        assert client.get("/api/dashboard", headers=admin).status_code == 200
        assert client.get("/api/inventory", headers=admin).status_code == 200
        assert client.get("/api/sales", headers=admin).status_code == 200
        assert client.get("/api/audit/inventory", headers=admin).status_code == 200

        for username, password in (
            ("pharmacist", "Pharma123!"),
            ("purchase", "Purchase123!"),
        ):
            rejected = client.post(
                "/api/auth/login",
                json={"username": username, "password": password},
            )
            assert rejected.status_code == 401

        assert client.get("/api/users/pharmacists", headers=admin).status_code == 404
        assert client.get("/api/users/purchase-managers", headers=admin).status_code == 404


def test_admin_sale_is_idempotent_and_reduces_stock() -> None:
    with TestClient(app) as client:
        admin = login(client)
        before = client.get("/api/inventory", headers=admin).json()
        paracetamol = next(row for row in before if row["medicine_code"] == "MED-001")
        initial_total = sum(
            row["on_hand_quantity"]
            for row in before
            if row["medicine_id"] == paracetamol["medicine_id"]
        )
        missing_customer = client.post(
            "/api/sales",
            headers=admin,
            json={
                "payment_method": "cash",
                "idempotency_key": "pytest-missing-customer-001",
                "items": [{"medicine_id": paracetamol["medicine_id"], "quantity": 1}],
            },
        )
        assert missing_customer.status_code == 422
        excessive_discount = client.post(
            "/api/sales",
            headers=admin,
            json={
                "payment_method": "cash",
                "idempotency_key": "pytest-excessive-discount-001",
                "discount_amount": 100,
                "customer": {
                    "customer_name": "Discount Test",
                    "phone_number": "9800000009",
                    "address": "Kathmandu",
                },
                "items": [{"medicine_id": paracetamol["medicine_id"], "quantity": 1}],
            },
        )
        assert excessive_discount.status_code == 422
        assert excessive_discount.json()["detail"] == (
            "Discount amount cannot be greater than the sale subtotal"
        )
        payload = {
            "payment_method": "cash",
            "idempotency_key": "pytest-admin-sale-0001",
            "discount_amount": 0.75,
            "customer": {
                "customer_name": "  Sita Sharma  ",
                "phone_number": "9800000000",
                "address": "Kathmandu",
            },
            "items": [{"medicine_id": paracetamol["medicine_id"], "quantity": 3}],
        }
        first = client.post("/api/sales", headers=admin, json=payload)
        retry = client.post("/api/sales", headers=admin, json=payload)
        assert first.status_code == 201
        assert retry.status_code == 201
        assert first.json()["id"] == retry.json()["id"]
        assert first.json()["pharmacist_name"] == "System Administrator"
        assert first.json()["customer"] == {
            "customer_name": "Sita Sharma",
            "phone_number": "9800000000",
            "address": "Kathmandu",
        }
        assert Decimal(str(first.json()["subtotal_amount"])) == Decimal("7.50")
        assert Decimal(str(first.json()["discount_amount"])) == Decimal("0.75")
        assert "discount_percent" not in first.json()
        assert Decimal(str(first.json()["total_amount"])) == Decimal("6.75")
        assert Decimal(str(first.json()["cost_amount"])) == Decimal("4.80")
        assert Decimal(str(first.json()["profit_amount"])) == Decimal("1.95")
        assert first.json()["lines"][0]["base_uom"] == "tablet"
        recorded = next(
            sale
            for sale in client.get("/api/sales", headers=admin).json()
            if sale["id"] == first.json()["id"]
        )
        assert recorded["customer"]["customer_name"] == "Sita Sharma"
        assert Decimal(str(recorded["profit_amount"])) == Decimal("1.95")

        after = client.get("/api/inventory", headers=admin).json()
        final_total = sum(
            row["on_hand_quantity"]
            for row in after
            if row["medicine_id"] == paracetamol["medicine_id"]
        )
        assert final_total == initial_total - 3

        deleted = client.delete(f"/api/sales/{first.json()['id']}", headers=admin)
        assert deleted.status_code == 204
        assert all(
            sale["id"] != first.json()["id"]
            for sale in client.get("/api/sales", headers=admin).json()
        )
        restored = client.get("/api/inventory", headers=admin).json()
        restored_total = sum(
            row["on_hand_quantity"]
            for row in restored
            if row["medicine_id"] == paracetamol["medicine_id"]
        )
        assert restored_total == initial_total
        audit = client.get("/api/audit/inventory", headers=admin).json()
        deletion_event = next(event for event in audit if event["entity_id"] == first.json()["id"])
        assert deletion_event["action"] == "sale.deleted"
        assert deletion_event["actor_username"] == "admin"
        assert first.json()["sale_number"] in deletion_event["details"]
        assert client.delete(f"/api/sales/{first.json()['id']}", headers=admin).status_code == 404


def test_admin_can_remove_one_sold_item_and_totals_are_recalculated() -> None:
    with TestClient(app) as client:
        admin = login(client)
        first = client.post(
            "/api/medicines",
            headers=admin,
            json=medicine_payload("LINE-DEL-01", "Line Delete One"),
        ).json()
        second = client.post(
            "/api/medicines",
            headers=admin,
            json=medicine_payload("LINE-DEL-02", "Line Delete Two"),
        ).json()
        for medicine, batch_number, unit_cost in (
            (first, "LINE-DEL-B01", 4),
            (second, "LINE-DEL-B02", 7),
        ):
            response = client.post(
                f"/api/medicines/{medicine['id']}/batches",
                headers=admin,
                json={
                    "batch_number": batch_number,
                    "expiry_date": "2032-12-31",
                    "supplier_name": "Line Delete Supplier",
                    "purchase_location": "Kathmandu",
                    "unit_cost": unit_cost,
                    "quantity": 10,
                    "disposition": "released",
                },
            )
            assert response.status_code == 201

        sale_response = client.post(
            "/api/sales",
            headers=admin,
            json={
                "payment_method": "cash",
                "idempotency_key": "pytest-line-delete-sale-001",
                "discount_amount": 3,
                "customer": {
                    "customer_name": "Line Delete Client",
                    "phone_number": "9800000001",
                    "address": "Kathmandu",
                },
                "items": [
                    {"medicine_id": first["id"], "quantity": 2},
                    {"medicine_id": second["id"], "quantity": 1},
                ],
            },
        )
        assert sale_response.status_code == 201
        sale = sale_response.json()
        first_line = next(line for line in sale["lines"] if line["medicine_id"] == first["id"])
        assert first_line["id"]

        removed = client.delete(f"/api/sales/{sale['id']}/lines/{first_line['id']}", headers=admin)
        assert removed.status_code == 204
        updated = next(
            item
            for item in client.get("/api/sales", headers=admin).json()
            if item["id"] == sale["id"]
        )
        assert [line["medicine_id"] for line in updated["lines"]] == [second["id"]]
        assert Decimal(str(updated["subtotal_amount"])) == Decimal("10.00")
        assert Decimal(str(updated["discount_amount"])) == Decimal("3.00")
        assert Decimal(str(updated["total_amount"])) == Decimal("7.00")
        assert Decimal(str(updated["cost_amount"])) == Decimal("7.00")
        assert Decimal(str(updated["profit_amount"])) == Decimal("0.00")

        inventory = client.get("/api/inventory", headers=admin).json()
        assert (
            sum(row["on_hand_quantity"] for row in inventory if row["medicine_id"] == first["id"])
            == 10
        )
        assert (
            sum(row["on_hand_quantity"] for row in inventory if row["medicine_id"] == second["id"])
            == 9
        )
        audit = client.get("/api/audit/inventory", headers=admin).json()
        line_event = next(event for event in audit if event["entity_id"] == first_line["id"])
        assert line_event["action"] == "sale.line_deleted"
        assert "restored stock" in line_event["details"]
        assert "discount amount 3.00 to 3.00" in line_event["details"]
        assert "profit 12.00 to 0.00" in line_event["details"]

        remaining_line = updated["lines"][0]
        assert (
            client.delete(
                f"/api/sales/{sale['id']}/lines/{remaining_line['id']}", headers=admin
            ).status_code
            == 204
        )
        assert all(
            item["id"] != sale["id"] for item in client.get("/api/sales", headers=admin).json()
        )
        restored_inventory = client.get("/api/inventory", headers=admin).json()
        assert (
            sum(
                row["on_hand_quantity"]
                for row in restored_inventory
                if row["medicine_id"] == second["id"]
            )
            == 10
        )


def test_admin_can_remove_part_of_a_sold_item_quantity() -> None:
    with TestClient(app) as client:
        admin = login(client)
        paracetamol = client.post(
            "/api/medicines",
            headers=admin,
            json=medicine_payload("PARTIAL-DEL-01", "Partial Paracetamol"),
        ).json()
        synex = client.post(
            "/api/medicines",
            headers=admin,
            json=medicine_payload("PARTIAL-DEL-02", "Partial Synex"),
        ).json()
        for medicine, batch_number, unit_cost in (
            (paracetamol, "PARTIAL-DEL-B01", 4),
            (synex, "PARTIAL-DEL-B02", 7),
        ):
            response = client.post(
                f"/api/medicines/{medicine['id']}/batches",
                headers=admin,
                json={
                    "batch_number": batch_number,
                    "expiry_date": "2032-12-31",
                    "supplier_name": "Partial Removal Supplier",
                    "purchase_location": "Kathmandu",
                    "unit_cost": unit_cost,
                    "quantity": 20,
                    "disposition": "released",
                },
            )
            assert response.status_code == 201

        response = client.post(
            "/api/sales",
            headers=admin,
            json={
                "payment_method": "cash",
                "idempotency_key": "pytest-partial-line-delete-001",
                "discount_amount": 30,
                "customer": {
                    "customer_name": "Partial Removal Client",
                    "phone_number": "9800000002",
                    "address": "Kathmandu",
                },
                "items": [
                    {"medicine_id": paracetamol["id"], "quantity": 15},
                    {"medicine_id": synex["id"], "quantity": 15},
                ],
            },
        )
        assert response.status_code == 201
        sale = response.json()
        paracetamol_line = next(
            line for line in sale["lines"] if line["medicine_id"] == paracetamol["id"]
        )

        removed = client.patch(
            f"/api/sales/{sale['id']}/lines/{paracetamol_line['id']}",
            headers=admin,
            json={"quantity": 5},
        )
        assert removed.status_code == 204

        updated = next(
            item
            for item in client.get("/api/sales", headers=admin).json()
            if item["id"] == sale["id"]
        )
        updated_paracetamol = next(
            line for line in updated["lines"] if line["medicine_id"] == paracetamol["id"]
        )
        updated_synex = next(
            line for line in updated["lines"] if line["medicine_id"] == synex["id"]
        )
        assert updated_paracetamol["quantity"] == 10
        assert Decimal(str(updated_paracetamol["line_total"])) == Decimal("100.00")
        assert updated_synex["quantity"] == 15
        assert Decimal(str(updated["subtotal_amount"])) == Decimal("250.00")
        assert Decimal(str(updated["discount_amount"])) == Decimal("30.00")
        assert Decimal(str(updated["total_amount"])) == Decimal("220.00")
        assert Decimal(str(updated["cost_amount"])) == Decimal("145.00")
        assert Decimal(str(updated["profit_amount"])) == Decimal("75.00")

        inventory = client.get("/api/inventory", headers=admin).json()
        assert (
            sum(
                row["on_hand_quantity"]
                for row in inventory
                if row["medicine_id"] == paracetamol["id"]
            )
            == 10
        )
        assert (
            sum(row["on_hand_quantity"] for row in inventory if row["medicine_id"] == synex["id"])
            == 5
        )

        excessive = client.patch(
            f"/api/sales/{sale['id']}/lines/{paracetamol_line['id']}",
            headers=admin,
            json={"quantity": 11},
        )
        assert excessive.status_code == 422
        assert excessive.json()["detail"] == (
            "Removed quantity cannot be greater than the sold quantity"
        )

        audit = client.get("/api/audit/inventory", headers=admin).json()
        event = next(
            item
            for item in audit
            if item["action"] == "sale.line_quantity_removed"
            and item["entity_id"] == paracetamol_line["id"]
        )
        assert "Removed 5 of Partial Paracetamol" in event["details"]
        assert "sale total 270.00 to 220.00" in event["details"]
        assert "profit 105.00 to 75.00" in event["details"]


def test_admin_can_manage_batches_and_sold_batch_history_is_protected() -> None:
    with TestClient(app) as client:
        admin = login(client)
        first_response = client.post(
            "/api/medicines",
            headers=admin,
            json=medicine_payload("MOVE-001", "Move From"),
        )
        second_response = client.post(
            "/api/medicines",
            headers=admin,
            json=medicine_payload("MOVE-002", "Move To"),
        )
        assert first_response.status_code == 201
        assert second_response.status_code == 201
        first = first_response.json()
        second = second_response.json()
        created = client.post(
            f"/api/medicines/{first['id']}/batches",
            headers=admin,
            json={
                "batch_number": "MOVE-BATCH",
                "expiry_date": "2030-12-31",
                "supplier_name": "Test Supplier",
                "purchase_location": "Kathmandu",
                "unit_cost": 5,
                "quantity": 10,
                "disposition": "released",
            },
        )
        assert created.status_code == 201
        batch = created.json()
        update_payload = {
            "medicine_id": second["id"],
            "batch_number": batch["batch_number"],
            "expiry_date": batch["expiry_date"],
            "supplier_name": batch["supplier_name"],
            "purchase_location": batch["purchase_location"],
            "unit_cost": batch["unit_cost"],
            "quantity": batch["on_hand_quantity"],
            "disposition": batch["disposition"],
        }
        moved = client.put(f"/api/batches/{batch['batch_id']}", headers=admin, json=update_payload)
        assert moved.status_code == 200
        assert moved.json()["medicine_id"] == second["id"]

        sale = client.post(
            "/api/sales",
            headers=admin,
            json={
                "payment_method": "online",
                "idempotency_key": "pytest-admin-moved-sale-001",
                "customer": {
                    "customer_name": "Hari Thapa",
                    "phone_number": "9811111111",
                    "address": "Lalitpur",
                },
                "items": [{"medicine_id": second["id"], "quantity": 1}],
            },
        )
        assert sale.status_code == 201
        assert sale.json()["customer"]["customer_name"] == "Hari Thapa"
        assert client.delete(f"/api/batches/{batch['batch_id']}", headers=admin).status_code == 409


def test_admin_inventory_deletion_is_audited() -> None:
    with TestClient(app) as client:
        admin = login(client)
        medicine = client.post(
            "/api/medicines",
            headers=admin,
            json=medicine_payload("DELETE-001", "Delete Test Medicine"),
        )
        assert medicine.status_code == 201
        medicine_id = medicine.json()["id"]
        batch = client.post(
            f"/api/medicines/{medicine_id}/batches",
            headers=admin,
            json={
                "batch_number": "DELETE-BATCH-001",
                "expiry_date": "2031-12-31",
                "supplier_name": "Delete Test Supplier",
                "purchase_location": "Kathmandu",
                "unit_cost": 1,
                "quantity": 4,
                "disposition": "released",
            },
        )
        assert batch.status_code == 201
        batch_id = batch.json()["batch_id"]
        assert client.delete(f"/api/medicines/{medicine_id}", headers=admin).status_code == 409
        assert client.delete(f"/api/batches/{batch_id}", headers=admin).status_code == 204
        assert client.delete(f"/api/medicines/{medicine_id}", headers=admin).status_code == 204

        audit = client.get("/api/audit/inventory", headers=admin)
        assert audit.status_code == 200
        relevant = [
            event for event in audit.json() if event["entity_id"] in {medicine_id, batch_id}
        ]
        assert {event["action"] for event in relevant} >= {
            "medicine.created",
            "medicine.deleted",
            "batch.purchased",
            "batch.deleted",
        }
        assert {event["actor_username"] for event in relevant} == {"admin"}
