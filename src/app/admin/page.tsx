import { createClient, createAdminClient } from "@/utils/supabase/server";
import { revalidatePath } from "next/cache";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { Plus, Compass, ArrowRight } from "lucide-react";
import { fetchEcosystemGapSummary } from "@/app/actions/podcast_hunter";

export default async function AdminIndexPage() {
  const adminClient = createAdminClient();
  
  const [{ data: eois }, gapSummary] = await Promise.all([
    adminClient
      .from("eois")
      .select("*, agencies(company_name, email)")
      .order("created_at", { ascending: false }),
    fetchEcosystemGapSummary(adminClient),
  ]);

  async function updateStatus(formData: FormData) {
    "use server";
    const id = formData.get("id") as string;
    const status = formData.get("status") as string;
    const adminClient = createAdminClient();
    await adminClient.from("eois").update({ status }).eq("id", id);
    revalidatePath("/admin");
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row justify-between md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold font-heading">Admin Dashboard (EOIs)</h1>
          <p className="text-muted-foreground mt-2">Manage all Expressions of Interest across the network.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" className="border-dentsu/40 text-dentsu hover:bg-dentsu/10" asChild>
            <Link href="/admin/podcasts#podcast-hunter">
              <Compass className="w-4 h-4 mr-2" />
              Hunt New Indian Podcasts
              {gapSummary.pendingCandidateCount > 0 && (
                <span className="ml-2 px-2 py-0.5 text-xs font-bold rounded-full bg-dentsu text-white">
                  {gapSummary.pendingCandidateCount}
                </span>
              )}
            </Link>
          </Button>
          <Button className="bg-dentsu hover:bg-dentsu/90 text-white" asChild>
            <Link href="/dashboard/eois/new">
              <Plus className="w-4 h-4 mr-2" />
              Create new EOI
            </Link>
          </Button>
        </div>
      </div>

      {/* Ecosystem Discovery Banner */}
      <div className="bg-card border border-border rounded-xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-bold uppercase tracking-wider text-dentsu flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5" />
            Ecosystem Expansion &amp; Regional Gap Radar
          </div>
          <p className="text-sm text-foreground">
            Tracking <strong>{gapSummary.totalActiveShows.toLocaleString()}</strong> active Indian shows (
            Heavyweights: {gapSummary.tierCounts.Heavyweights} · Mainstream: {gapSummary.tierCounts.Mainstream} · Rising Stars: {gapSummary.tierCounts["Rising Stars"]}).{" "}
            {gapSummary.thinRegionalLanguages[0] && (
              <>
                Top regional gap: <strong>{gapSummary.thinRegionalLanguages[0].language}</strong> ({gapSummary.thinRegionalLanguages[0].count} shows).
              </>
            )}
          </p>
        </div>
        <Button size="sm" className="bg-dentsu hover:bg-dentsu/90 text-white flex-shrink-0" asChild>
          <Link href="/admin/podcasts#podcast-hunter">
            Open Podcast Hunter
            <ArrowRight className="w-4 h-4 ml-1.5" />
          </Link>
        </Button>
      </div>

      <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-muted/50 border-b border-border text-sm text-muted-foreground">
              <th className="p-4 font-medium">Campaign</th>
              <th className="p-4 font-medium">Agency / Brand</th>
              <th className="p-4 font-medium">Budget</th>
              <th className="p-4 font-medium">Submitted</th>
              <th className="p-4 font-medium text-right">Status Action</th>
            </tr>
          </thead>
          <tbody>
            {!eois || eois.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-muted-foreground">No campaigns submitted yet.</td>
              </tr>
            ) : (
              eois.map((eoi) => (
                <tr key={eoi.id} className="border-b border-border hover:bg-muted/30 transition-colors">
                  <td className="p-4">
                    <div className="font-bold">{eoi.campaign_name}</div>
                    <div className="text-sm text-muted-foreground line-clamp-1 max-w-[200px]">{eoi.campaign_objective || 'No objective provided'}</div>
                  </td>
                  <td className="p-4">
                    <div className="font-medium">{eoi.agencies?.company_name || 'Direct'}</div>
                    <div className="text-xs text-muted-foreground">{eoi.brand}</div>
                  </td>
                  <td className="p-4">
                    <div className="text-sm font-medium">{eoi.budget_range || 'TBD'}</div>
                  </td>
                  <td className="p-4 text-sm text-muted-foreground">
                    {new Date(eoi.created_at).toLocaleDateString()}
                  </td>
                  <td className="p-4 text-right">
                    <form action={updateStatus} className="inline-flex items-center space-x-2">
                      <input type="hidden" name="id" value={eoi.id} />
                      <select 
                        name="status" 
                        defaultValue={eoi.status}
                        className="bg-background border border-input rounded text-sm p-1"
                      >
                        <option value="draft">Draft</option>
                        <option value="under_review">Under Review</option>
                        <option value="approved">Approved</option>
                        <option value="rejected">Rejected</option>
                      </select>
                      <button type="submit" className="text-xs bg-secondary hover:bg-secondary/80 px-2 py-1 rounded">
                        Save
                      </button>
                    </form>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
