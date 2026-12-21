import { Route } from "react-router";
import RequireRole from "../components/RequireRole";
import { ROLE_GROUPS } from "../lib/roles";
import ProgramCoordinatorLayout from "../pages/program_coordinator/layout";
import ProgramHome from "../pages/program_coordinator";
import Update from "../pages/program_coordinator/Update";
import Session from "../pages/program_coordinator/Session";
import Upload from "../pages/program_coordinator/Upload";
import Attendance from "../pages/program_coordinator/Attendance";
import TrainingPerformanceUpload from "../pages/program_coordinator/TrainingPerformanceUpload";
import FacultyHome from "../pages/faculty_coordinator/FacultyHome";
import FacultyAttendanceTable from "../pages/faculty_coordinator/FacultyAttendanceTable";
import MyProfile from "../components/MyProfile";

const ProgramCoordinatorRoutes = () => {
  return (
    <Route element={<RequireRole allowed={ROLE_GROUPS.TRAINING_ALL} />}>
      <Route path="/program_coordinator" element={<ProgramCoordinatorLayout />}>
        <Route index element={<FacultyHome embedded />} />
        <Route path="student-data" element={<ProgramHome />} />
        <Route path="session-creation" element={<Session />} />
        <Route
          path="session-attendance"
          element={<FacultyHome embedded />}
        />
        <Route
          path="session-attendance/table"
          element={<FacultyAttendanceTable embedded />}
        />
        <Route path="attendance-and-marks" element={<Attendance />} />
        <Route path="update-attendance" element={<Update />} />
        <Route path="upload-file" element={<Upload />} />
        <Route
          path="performance-upload"
          element={<TrainingPerformanceUpload />}
        />
        <Route path="profile" element={<MyProfile />} />
      </Route>
    </Route>
  );
};

export default ProgramCoordinatorRoutes;
