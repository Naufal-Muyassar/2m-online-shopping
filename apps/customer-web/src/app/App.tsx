import { Navigate, Route, Routes } from "react-router-dom";
import { LoginPage, RegisterPage } from "../features/auth/AuthPages";
import { AccountPage } from "../features/auth/AccountPage";
import { ChatListPage } from "../features/chat/ChatListPage";
import { ChatRoomPage } from "../features/chat/ChatRoomPage";
import { AssistantPage } from "../features/assistant/AssistantPage";
import { HelpPage } from "../features/help/HelpPage";
import { AddressPage } from "../features/address/AddressPage";
import { BranchPicker } from "../features/catalog/BranchPicker";
import { CatalogPage } from "../features/catalog/CatalogPage";
import { ProductPage } from "../features/catalog/ProductPage";
import { CartPage } from "../features/cart/CartPage";
import { CheckoutPage } from "../features/checkout/CheckoutPage";
import { OrderStatusPage } from "../features/orders/OrderStatusPage";
import { OrdersPage } from "../features/orders/OrdersPage";
import { PaymentReturnPage } from "../features/orders/PaymentReturnPage";
import { MockPayPage } from "../features/orders/MockPayPage";
import { Layout, RequireAuth } from "./Layout";

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route element={<Layout />}>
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
  );
}
