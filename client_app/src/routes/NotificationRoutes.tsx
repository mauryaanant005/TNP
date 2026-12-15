import { Route } from "react-router";
import NotificationParent from "../pages/notification/notification-parent";
import NotificationList from "../pages/notification/notification-list";
import CreateNotification from "../pages/notification/create-notification";
import NotificationDetail from "../pages/notification/notification-detail";

export const NotificationRoutes = () => (
  <Route path="/notifications" element={<NotificationParent />}>
    <Route index element={<NotificationList />} />
    <Route path="create" element={<CreateNotification />} />
    <Route path="edit/:id" element={<CreateNotification />} />
    <Route path=":id" element={<NotificationDetail />} />
  </Route>
);

export default NotificationRoutes;
