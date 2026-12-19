import { Route } from "react-router";
import RequireRole from "../components/RequireRole";
import { ROLE_GROUPS } from "../lib/roles";
import FacultyLayout from "../pages/faculty_coordinator/FacultyLayout";
import FacultyHome from "../pages/faculty_coordinator/FacultyHome";
import FacultyTablePage from "../pages/faculty_coordinator/FacultyAttendanceTable";
import MyProfile from "../components/MyProfile";

const FacultyRoutes = () => {
  return (
    <Route element={<RequireRole allowed={ROLE_GROUPS.TRAINING_DELIVERY} />}>
      <Route path="/faculty_coordinator" element={<FacultyLayout />}>
        <Route index element={<FacultyHome />} />
        <Route path="attendance" element={<FacultyTablePage />} />
        <Route path="profile" element={<MyProfile />} />
      </Route>
    </Route>
  );
};

export default FacultyRoutes;
