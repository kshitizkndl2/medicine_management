import { configureStore, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { useDispatch, useSelector } from "react-redux";
import type { TypedUseSelectorHook } from "react-redux";
import type { User } from "./types";

const auth = createSlice({
  name: "auth",
  initialState: { user: null as User | null, ready: false },
  reducers: {
    authenticated: (state, action: PayloadAction<User>) => { state.user = action.payload; state.ready = true; },
    signedOut: (state) => { state.user = null; state.ready = true; },
  },
});
export const { authenticated, signedOut } = auth.actions;
export const store = configureStore({ reducer: { auth: auth.reducer } });
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
