import PlacementCompanyEditor, {
  FormDataType,
  JobOffer,
  NoticeType,
  TCET_DEPARTMENTS,
} from "./components/placement/PlacementCompanyEditor";

export type { JobOffer, NoticeType, FormDataType };
export { TCET_DEPARTMENTS };

const PlacementCompany = () => {
  return <PlacementCompanyEditor mode="create" />;
};

export default PlacementCompany;
