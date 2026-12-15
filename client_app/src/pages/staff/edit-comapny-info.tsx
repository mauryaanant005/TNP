import { useSearchParams } from "react-router";
import PlacementCompanyEditor from "./components/placement/PlacementCompanyEditor";

const EditCompanyInfo = () => {
  const [searchParams] = useSearchParams();
  const id = searchParams.get("id");

  return <PlacementCompanyEditor mode="edit" companyId={id} />;
};

export default EditCompanyInfo;
