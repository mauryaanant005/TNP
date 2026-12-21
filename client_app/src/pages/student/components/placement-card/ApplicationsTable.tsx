import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

type Progress = {
  aptitude_test?: boolean;
  coding_test?: boolean;
  gd?: boolean;
  technical_interview?: boolean;
  hr_interview?: boolean;
  final_result: string;
};

type JobOffer = {
  role?: string;
};

type Application = {
  application_id: string | number;
  company_name: string;
  job_offer?: JobOffer;
  interested?: boolean;
  not_interested_reason?: string;
  application_date: string;
  progress: Progress;
};

export function ApplicationsTable({
  applications,
}: {
  applications: Application[];
}) {
  if (applications.length === 0) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm font-medium text-zinc-800">No applications yet</p>
        <p className="text-xs text-zinc-500 mt-1">
          Respond to placement drive notices in Notifications to see them here.
        </p>
      </div>
    );
  }

  return (
    <Table>
      <TableHeader className="bg-zinc-50">
        <TableRow className="border-b border-zinc-200">
          <TableHead className="font-semibold text-zinc-700">Company</TableHead>
          <TableHead className="font-semibold text-zinc-700">Role</TableHead>
          <TableHead className="font-semibold text-zinc-700">Date</TableHead>
          <TableHead className="font-semibold text-zinc-700">Progress</TableHead>
          <TableHead className="font-semibold text-zinc-700 text-right">
            Status
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {applications.map((app) => (
          <TableRow
            key={app.application_id}
            className="border-b border-zinc-100 last:border-b-0"
          >
            <TableCell className="font-medium text-zinc-900">
              {app.company_name}
            </TableCell>
            <TableCell className="text-zinc-700">
              {app.interested === false
                ? "Declined"
                : app.job_offer?.role || "General"}
            </TableCell>
            <TableCell className="text-zinc-600 whitespace-nowrap">
              {new Date(app.application_date).toLocaleDateString("en-IN")}
            </TableCell>
            <TableCell>
              {app.interested === false ? (
                <span className="text-xs text-zinc-500">
                  Reason: {app.not_interested_reason || "Not specified"}
                </span>
              ) : (
                <ProgressSteps progress={app.progress} />
              )}
            </TableCell>
            <TableCell className="text-right">
              <Badge
                variant="outline"
                className={
                  app.interested === false
                    ? "bg-zinc-50 text-zinc-600 border-zinc-200"
                    : app.progress.final_result === "Selected"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : app.progress.final_result === "Rejected"
                    ? "bg-red-50 text-red-700 border-red-200"
                    : "bg-zinc-50 text-zinc-700 border-zinc-200"
                }
              >
                {app.interested === false
                  ? "Not Interested"
                  : app.progress.final_result || "Pending"}
              </Badge>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function ProgressSteps({ progress }: { progress: Progress }) {
  const steps = [
    { name: "Aptitude", key: "aptitude_test" },
    { name: "Coding", key: "coding_test" },
    { name: "GD", key: "gd" },
    { name: "Tech", key: "technical_interview" },
    { name: "HR", key: "hr_interview" },
  ] as const;

  return (
    <div className="flex flex-wrap gap-1.5 items-center">
      {steps.map((step) => {
        const done = Boolean(progress[step.key]);
        return (
          <span
            key={step.key}
            className={`px-2 py-0.5 text-xs rounded border font-medium ${
              done
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-zinc-50 text-zinc-500 border-zinc-200"
            }`}
          >
            {step.name}
          </span>
        );
      })}
    </div>
  );
}
