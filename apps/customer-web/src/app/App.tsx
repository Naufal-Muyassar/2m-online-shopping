import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { lazyPage, preloadPages, Tooltips } from "@2m/ui";
import { BranchPicker } from "../features/catalog/BranchPicker";
import { CatalogPage } from "../features/catalog/CatalogPage";
import { Layout, RequireAuth } from "./Layout";

// The branch picker and the catalogue are where visits start, so they come with the app. Every other page has its own
// file, fetched while the browser is idle.
const LoginPage = lazyPage(async () => (await import("../features/auth/AuthPages")).LoginPage);
const RegisterPage = lazyPage(async () => (await import("../features/auth/AuthPages")).RegisterPage);
const ProductPage = lazyPage(async () => (await import("../features/catalog/ProductPage")).ProductPage);
const CartPage = lazyPage(async () => (await import("../features/cart/CartPage")).CartPage);
const AddressPage = lazyPage(async () => (await import("../features/address/AddressPage")).AddressPage);
const CheckoutPage = lazyPage(async () => (await import("../features/checkout/CheckoutPage")).CheckoutPage);
const OrdersPage = lazyPage(async () => (await import("../features/orders/OrdersPage")).OrdersPage);
const OrderStatusPage = lazyPage(async () => (await import("../features/orders/OrderStatusPage")).OrderStatusPage);
const PaymentReturnPage = lazyPage(async () => (await import("../features/orders/PaymentReturnPage")).PaymentReturnPage);
const MockPayPage = lazyPage(async () => (await import("../features/orders/MockPayPage")).MockPayPage);
const ChatListPage = lazyPage(async () => (await import("../features/chat/ChatListPage")).ChatListPage);
const ChatRoomPage = lazyPage(async () => (await import("../features/chat/ChatRoomPage")).ChatRoomPage);
const AssistantPage = lazyPage(async () => (await import("../features/assistant/AssistantPage")).AssistantPage);
const AccountPage = lazyPage(async () => (await import("../features/auth/AccountPage")).AccountPage);
const HelpPage = lazyPage(async () => (await import("../features/help/HelpPage")).HelpPage);

export function App() {
  useEffect(preloadPages, []);
  return (
    <>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/" element={<BranchPicker />} />
          <Route path="/b/:branchId" element={<CatalogPage />} />
          <Route path="/b/:branchId/p/:productId" element={<ProductPage />} />
          <Route path="/bantuan" element={<HelpPage />} />
          <Route element={<RequireAuth />}>
            <Route path="/mock-pay/:invoiceId" element={<MockPayPage />} />
            <Route path="/b/:branchId/cart" element={<CartPage />} />
            <Route path="/b/:branchId/address" element={<AddressPage />} />
            <Route path="/b/:branchId/checkout" element={<CheckoutPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/orders/:orderId" element={<OrderStatusPage />} />
            <Route path="/orders/:orderId/return" element={<PaymentReturnPage />} />
            <Route path="/chat" element={<ChatListPage />} />
            <Route path="/chat/:threadId" element={<ChatRoomPage />} />
            <Route path="/asisten" element={<AssistantPage />} />
            <Route path="/account" element={<AccountPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      <Tooltips />
    </>
  );
}
