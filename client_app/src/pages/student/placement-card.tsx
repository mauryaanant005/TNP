import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ApplicationsTable } from "./components/placement-card/ApplicationsTable";
import { OffersTable } from "./components/placement-card/OffersTable";

interface PlacementCardPayload {
  applications: any[];
  offers: any[];
  academic_year: string;
}

export default function PlacementCard() {
  const [data, setData] = useState<PlacementCardPayload>({
    applications: [],
    offers: [],
    academic_year: "",
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchDashboardData() {
      setLoading(true);
      setError(null);
      try {
        const response = await apiFetch("/api/student/placement-card/", {
          credentials: "include",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) {
          throw new Error(
            response.status === 401
              ? "Your session expired. Please sign in again."
              : `Failed to load placement card (${response.status}).`
          );
        }
        const result = await response.json();
        if (!cancelled) {
          setData({
            applications: Array.isArray(result.applications) ? result.applications : [],
            offers: Array.isArray(result.offers) ? result.offers : [],
            academic_year: result.academic_year || "",
          });
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load placement card.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchDashboardData();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="py-16 text-center text-sm text-zinc-500">
        Loading placement card...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="border-b border-zinc-200 pb-4">
        <h1 className="text-xl font-semibold text-zinc-900">Placement Card</h1>
        <p className="text-sm text-zinc-500 mt-0.5">
          Track your placement drive applications, selection rounds, and received offers.
        </p>
      </div>

      {/* Summary counts */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-3">
          <p className="text-xs font-medium text-zinc-500">Applications</p>
          <p className="text-xl font-semibold text-zinc-900 mt-1">
            {data.applications.length}
          </p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-3">
          <p className="text-xs font-medium text-zinc-500">Offers Received</p>
          <p className="text-xl font-semibold text-[#153f74] mt-1">
            {data.offers.length}
          </p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-3 col-span-2 sm:col-span-1">
          <p className="text-xs font-medium text-zinc-500">Academic Year</p>
          <p className="text-xl font-semibold text-zinc-900 mt-1">
            {data.academic_year || "—"}
          </p>
        </div>
      </div>

      <Tabs defaultValue="applications" className="w-full space-y-4">
        <TabsList className="grid w-full max-w-md grid-cols-2 bg-zinc-100 border border-zinc-200">
          <TabsTrigger
            value="applications"
            className="data-[state=active]:bg-white data-[state=active]:text-zinc-900"
          >
            My Applications ({data.applications.length})
          </TabsTrigger>
          <TabsTrigger
            value="offers"
            className="data-[state=active]:bg-white data-[state=active]:text-zinc-900"
          >
            My Offers ({data.offers.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="applications">
          <Card className="border border-zinc-200 shadow-none">
            <CardHeader className="border-b border-zinc-200 py-4">
              <CardTitle className="text-base font-semibold text-zinc-900">
                My Applications
              </CardTitle>
              <CardDescription className="text-xs text-zinc-500">
                Companies you have responded to and your round-by-round progress.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <ApplicationsTable applications={data.applications} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="offers">
          <Card className="border border-zinc-200 shadow-none">
            <CardHeader className="border-b border-zinc-200 py-4">
              <CardTitle className="text-base font-semibold text-zinc-900">
                My Offers
              </CardTitle>
              <CardDescription className="text-xs text-zinc-500">
                Official placement offers recorded against your profile.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <OffersTable offers={data.offers} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
