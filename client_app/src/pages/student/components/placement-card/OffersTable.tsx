import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

type Offer = {
  offer_id: string | number;
  company_name: string;
  role: string;
  salary: number | string;
  offer_type: string;
  offer_date: string;
  status: string;
};

function formatOfferSalary(raw: number | string): string {
  const num = Number(raw);
  if (Number.isNaN(num) || num <= 0) return "—";
  if (num >= 10000) return `₹${num.toLocaleString("en-IN")}`;
  return `₹${num} LPA`;
}

export function OffersTable({ offers }: { offers: Offer[] }) {
  if (offers.length === 0) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm font-medium text-zinc-800">No offers received yet</p>
        <p className="text-xs text-zinc-500 mt-1">
          Offers will appear here once finalized by the T&amp;P Cell.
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
          <TableHead className="font-semibold text-zinc-700">Package</TableHead>
          <TableHead className="font-semibold text-zinc-700">Type</TableHead>
          <TableHead className="font-semibold text-zinc-700">Date</TableHead>
          <TableHead className="font-semibold text-zinc-700 text-right">
            Status
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {offers.map((offer) => (
          <TableRow
            key={offer.offer_id}
            className="border-b border-zinc-100 last:border-b-0"
          >
            <TableCell className="font-medium text-zinc-900">
              {offer.company_name}
            </TableCell>
            <TableCell className="text-zinc-700">{offer.role || "—"}</TableCell>
            <TableCell className="text-zinc-900 font-medium">
              {formatOfferSalary(offer.salary)}
            </TableCell>
            <TableCell className="text-zinc-700">{offer.offer_type}</TableCell>
            <TableCell className="text-zinc-600 whitespace-nowrap">
              {new Date(offer.offer_date).toLocaleDateString("en-IN")}
            </TableCell>
            <TableCell className="text-right">
              <OfferStatusBadge status={offer.status} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function OfferStatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase();
  const cls =
    s === "accepted" || s === "joined"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : s === "rejected"
      ? "bg-red-50 text-red-700 border-red-200"
      : "bg-zinc-50 text-zinc-700 border-zinc-200";
  return (
    <Badge variant="outline" className={cls}>
      {status}
    </Badge>
  );
}
