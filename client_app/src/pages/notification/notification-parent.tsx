import { useAtomValue } from "jotai";
import { Outlet } from "react-router";
import { authAtom } from "@/authAtom";
import StaffLayout from "@/pages/staff/StaffLayout";
import PlacementLayout from "@/pages/placement_officer/PlacementLayout";
import TrainingLayout from "@/pages/training_officer/TrainingLayout";
import InternshipLayout from "@/pages/internship_officer/InternshipLayout";
import DepartmentParent from "@/pages/department_coordinator/DepartmentParent";
import ProgramCoordinatorLayout from "@/pages/program_coordinator/layout";
import PrincipalLayout from "@/pages/principal/PrincipalLayout";
import FacultySidebar from "@/pages/faculty_coordinator/components/Sidebar";
import StudentLayout from "@/pages/student/student_layout";

const NotificationParent = () => {
  const authUser = useAtomValue(authAtom);
  const role = authUser?.role;

  if (role === "staff" || role === "system_admin") {
    return <StaffLayout />;
  }
  if (role === "placement_officer") {
    return <PlacementLayout />;
  }
  if (role === "training_officer") {
    return <TrainingLayout />;
  }
  if (role === "internship_officer") {
    return <InternshipLayout />;
  }
  if (role === "principal") {
    return <PrincipalLayout />;
  }
  if (role === "program_coordinator") {
    return <ProgramCoordinatorLayout />;
  }
  if (role === "faculty") {
    if (authUser?.program) {
      return <ProgramCoordinatorLayout />;
    }
    if (authUser?.department) {
      return <DepartmentParent />;
    }
    return (
      <div className="ribbon">
        <div className="app">
          <FacultySidebar />
          <main className="main-content1">
            <Outlet />
          </main>
        </div>
      </div>
    );
  }

  return <StudentLayout />;
};

export default NotificationParent;
