import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PredictForm } from "@/components/predict/predict-form";
import { PageBody, PageHeader } from "@/components/site/page-header";
import { DatasetPicker } from "@/components/site/dataset-picker";
import { EmptyState } from "@/components/ui/empty-state";
import { ProvisionalNote } from "@/components/ui/provisional-note";
import { StaleBanner } from "@/components/ui/stale-banner";
import { displayName, formatNumber } from "@/lib/format";
import { parsePositive, unitLabel } from "@/lib/prediction";
import { getViewer } from "@/server/auth/viewer";
import { listAccessibleDatasets } from "@/server/datasets/service";
import { HttpError } from "@/server/http/errors";
import { activeModel } from "@/server/modeling/active";
import { predictionContext } from "@/server/prediction/service";

export const metadata: Metadata = { title: "Prediksi" };
export const dynamic = "force-dynamic";

type Query = { dataset?: string | string[]; umur?: string | string[]; luas?: string | string[] };

/** Only well-formed numbers from the address bar reach the form. */
const prefill = (value: string | string[] | undefined) =>
  typeof value === "string" && value.length <= 20 && parsePositive(value) !== null ? value : "";

export default async function PredictPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const viewer = await getViewer();
  const datasets = await listAccessibleDatasets(viewer);
  const wanted = query.dataset ?? datasets.find(d => d.mode === "demo")?.slug ?? datasets[0]?.id;
  const title = <>Perkirakan hasil <em>kebunmu.</em></>;
  if (!wanted) {
    return (
      <PageBody narrow>
        <PageHeader label="Prediksi" title={title} />
        <EmptyState title="Belum ada data" body="Belum ada data yang bisa dipakai untuk perkiraan."
          action={{ href: "/data", label: "Buka halaman Data" }} />
      </PageBody>
    );
  }
  if (typeof wanted !== "string") notFound();
  const { dataset: d, model } = await predictionContext(viewer, wanted).catch(error => {
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  });
  const validated = model ? await activeModel(viewer, d.id) : null;
  const admin = viewer.kind === "user" && viewer.isAdmin;
  const options = datasets.filter(option => !option.archived);
  const name = displayName(d.name);
  const summary = "Isi umur pohon dan luas lahan untuk melihat perkiraan hasil kelapa setahun."
    + (validated ? ` Rata-rata perkiraan meleset sekitar ${formatNumber(validated.result.metrics.main.mae, 0)} ${unitLabel(d.productionUnit)}.` : "");

  return (
    <PageBody narrow>
      <PageHeader label="Prediksi" title={title} summary={summary}
        status={[`Data: ${name}`, model ? `Model versi ${model.version}` : "Belum ada model yang dipakai"]}>
        {d.qualityState === "provisional" && <ProvisionalNote className="mt-3" />}
      </PageHeader>
      <DatasetPicker label="Pilih data" options={options} current={d.id} base="/prediksi" />
      {!model ? (
        <EmptyState title="Belum ada model yang dipakai"
          body={admin ? "Latih lalu aktifkan model di halaman Model." : "Perkiraan bisa dihitung setelah admin mengaktifkan model."}
          action={{ href: (admin ? "/model?dataset=" : "/data?dataset=") + d.slug, label: admin ? "Buka halaman Model" : "Lihat datanya" }} />
      ) : (
        <div className="space-y-4">
          <StaleBanner datasetSlug={d.slug} runRevision={model.revision} datasetRevision={model.currentRevision} isAdmin={admin} />
          <PredictForm key={d.id + ":" + model.id} datasetId={d.id} datasetName={name} datasetSlug={d.slug}
            ranges={model.ranges} areaUnit={model.areaUnit} isAdmin={admin}
            initial={{ age: prefill(query.umur), area: prefill(query.luas) }} />
          <p className="pt-4 text-sm text-muted">
            Penasaran cara menghitungnya? <Link href="/metodologi" className="font-semibold text-forest underline underline-offset-4">Baca metodologi</Link>.
          </p>
        </div>
      )}
    </PageBody>
  );
}
