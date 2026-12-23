import { Route } from "react-router";
import RequireRole from "../components/RequireRole";
import { Role } from "../lib/roles";
import NoticeDataLayout from "../pages/notice_data/NoticeDataLayout";
import NoticeDataOverview from "../pages/notice_data/NoticeDataOverview";
import NoticeRegisterPage from "../pages/notice_data/NoticeRegisterPage";
import NoticeAnalyticsPage from "../pages/notice_data/NoticeAnalyticsPage";
import NoticeSyncAuditPage from "../pages/notice_data/NoticeSyncAuditPage";

const NOTICE_DATA_ALLOWED_ROLES: Role[] = [
  "system_admin",
  "staff",
  "principal",
  "placement_officer",
  "internship_officer",
  "training_officer",
  "department_coordinator",
  "program_coordinator",
  "faculty",
];

const NoticeDataRoutes = () => {
  return (
    <Route element={<RequireRole allowed={NOTICE_DATA_ALLOWED_ROLES} />}>
      <Route path="/notice-data" element={<NoticeDataLayout />}>
        <Route index element={<NoticeDataOverview />} />
        <Route path="placement" element={<NoticeRegisterPage slug="placement" />} />
        <Route path="internship" element={<NoticeRegisterPage slug="internship" />} />
        <Route path="training" element={<NoticeRegisterPage slug="training" />} />
        <Route path="infrastructure" element={<NoticeRegisterPage slug="infrastructure" />} />
        <Route path="duty-chart" element={<NoticeRegisterPage slug="duty-chart" />} />
        <Route path="analytics" element={<NoticeAnalyticsPage />} />
        <Route path="audit" element={<NoticeSyncAuditPage />} />
      </Route>
    </Route>
  );
};

export default NoticeDataRoutes;
