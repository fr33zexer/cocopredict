import Image from "next/image";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { HomePrediction } from "@/components/predict/home-prediction";
import { ProvisionalNote } from "@/components/ui/provisional-note";
import { StaleBanner } from "@/components/ui/stale-banner";
import { formatInteger, formatNumber } from "@/lib/format";
import { unitLabel } from "@/lib/prediction";
import { getViewer } from "@/server/auth/viewer";
import { listAccessibleDatasets } from "@/server/datasets/service";
import { activeModel } from "@/server/modeling/active";

export const dynamic = "force-dynamic";

async function load() {
  try {
    const viewer = await getViewer();
    const demo = (await listAccessibleDatasets(viewer)).find(d => d.mode === "demo") ?? null;
    const model = demo ? await activeModel(viewer, demo.id) : null;
    return { admin: viewer.kind === "user" && viewer.isAdmin, demo, model };
  } catch (e) {
    unstable_rethrow(e);
    return null;
  }
}

type Data = NonNullable<Awaited<ReturnType<typeof load>>>;

/** FAQ answers. Every number comes from the model in use; without one, no number is shown. */
function questions(data: Data | null): Array<{ q: string; a: string }> {
  const model = data?.model ?? null;
  const metrics = model?.result.metrics;
  const age = model?.result.coefficients.age;
  const unit = data?.demo ? unitLabel(data.demo.productionUnit) : "kg/tahun";
  const n = model ? formatInteger(model.run.count) : null;
  const noModel = "Belum ada model yang dipakai, jadi belum ada angka yang bisa ditampilkan.";
  return [
    {
      q: "Apa itu CocoPredict?",
      a: "Website kecil untuk memperkirakan hasil kelapa setahun dari dua hal: umur pohon dan luas lahan. Ini proyek mata kuliah, bukan layanan penyuluhan pertanian.",
    },
    {
      q: "Dari mana datanya?",
      a: `Dari ${n ? n + " " : ""}catatan petani kelapa di Aceh Barat Daya yang dimuat dalam skripsi Alghifari (2026). Nama petani diganti kode, dan angkanya dipakai apa adanya.`,
    },
    {
      q: "Seberapa akurat?",
      a: metrics
        ? `Saat diuji pada data yang tidak ikut dilatih, perkiraannya rata-rata meleset sekitar ${formatNumber(metrics.main.mae, 0)} ${unit}.`
          + (metrics.area.mae < metrics.main.mae
            ? ` Pada data ini, model yang hanya memakai luas lahan sedikit lebih tepat (meleset ${formatNumber(metrics.area.mae, 0)} ${unit}).`
            : "")
          + " Anggap hasilnya sebagai gambaran kasar."
        : noModel,
    },
    {
      q: "Apa arti R²?",
      a: "R² menunjukkan seberapa jauh model lebih baik daripada sekadar menebak rata-rata. Nilai 1 berarti semua tebakan tepat, nilai 0 berarti tidak lebih baik."
        + (metrics ? ` Model yang dipakai sekarang mencapai ${formatNumber(metrics.main.r2, 2)} pada data uji.` : " " + noModel),
    },
    age === undefined
      ? { q: "Apa arti koefisien umur?", a: noModel }
      : age < 0
        ? {
            q: "Kenapa koefisien umur negatif?",
            a: `Pada luas lahan yang sama, setiap tambahan satu tahun umur di data ini berpasangan dengan hasil sekitar ${formatNumber(Math.abs(age), 1)} ${unit} lebih sedikit. Itu pola pada ${n} catatan ini, bukan bukti bahwa umur menurunkan hasil.`,
          }
        : {
            q: "Apa arti koefisien umur?",
            a: `Pada luas lahan yang sama, setiap tambahan satu tahun umur di data ini berpasangan dengan hasil sekitar ${formatNumber(age, 1)} ${unit} lebih banyak. Itu pola statistik, bukan bukti sebab-akibat.`,
          },
    {
      q: "Kenapa hasil bisa negatif?",
      a: "Model menarik garis lurus dari data, dan garis itu tidak tahu bahwa hasil panen mustahil di bawah nol. Untuk sebagian kebun yang sangat kecil angkanya bisa negatif. Angka itu tetap ditampilkan dengan peringatan.",
    },
    {
      q: "Apa maksud data provisional?",
      a: "Satuan luas lahan dan arti angka produksinya belum bisa dipastikan dari sumbernya. Karena itu hasilnya hanya untuk demonstrasi, bukan dasar keputusan panen atau usaha.",
    },
  ];
}

const STEPS = [
  ["01", "Data petani", "Umur pohon, luas lahan, dan hasil setahun dicatat dari kebun-kebun di Aceh Barat Daya."],
  ["02", "Model mempelajari pola", "Komputer mencari garis yang paling pas menghubungkan umur dan luas dengan hasil."],
  ["03", "Kamu mendapat perkiraan", "Isi umur dan luas kebunmu, lalu lihat perkiraan hasil beserta peringatannya."],
] as const;

const CARDS = [
  { href: "/data", title: "Data", text: "Lihat catatan kebun yang dipakai, lengkap dengan grafiknya.",
    image: "/images/kelapa-di-antara-pelepah.webp", alt: "Beberapa tandan kelapa hijau di antara pelepah" },
  { href: "/model", title: "Model", text: "Seberapa jauh perkiraannya meleset, dan versi mana yang dipakai.",
    image: "/images/kelapa-tertimpa-matahari.webp", alt: "Buah kelapa hijau tertimpa matahari, dilihat dari bawah" },
  { href: "/metodologi", title: "Metodologi", text: "Cara menghitung, asal data, dan batas pemakaiannya.",
    image: "/images/tajuk-kelapa-berbuah-kuning.webp", alt: "Tajuk pohon kelapa dengan buah kuning kehijauan" },
];

export default async function HomePage() {
  const data = await load();
  const demo = data?.demo ?? null;
  const model = data?.model ?? null;

  return (
    <>
      <section aria-labelledby="judul" className="on-dark relative -mt-18 flex min-h-[min(44rem,100svh)] items-center bg-forest text-ivory">
        <Image src="/images/buah-kelapa-latar-gelap.webp" alt="Empat buah kelapa hijau pada tandannya dengan latar gelap"
          fill preload fetchPriority="high" sizes="100vw" className="object-cover object-[72%_center]" />
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-charcoal/90 via-charcoal/60 to-charcoal/10" />
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-charcoal/60 to-transparent" />
        <div className="relative mx-auto w-full max-w-7xl px-5 pb-32 pt-32 sm:px-8">
          <p className="eyebrow">Perkiraan hasil kelapa</p>
          <h1 id="judul" className="mt-5 max-w-2xl font-display text-6xl leading-[0.98] sm:text-7xl lg:text-8xl">
            Berapa hasil kebun <em>kelapamu?</em>
          </h1>
          <p className="mt-6 max-w-md text-lg leading-relaxed">
            Cukup umur pohon dan luas lahan untuk mendapat gambaran hasil setahun.
          </p>
          <Link href="#cara-kerja" className="link-line mt-8">
            Lihat cara kerjanya <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>

      <div className="relative z-10 mx-auto -mt-16 max-w-6xl px-5 sm:px-8">
        <div id="hitung" className="border border-forest/20 bg-paper">
          <HomePrediction state={
            data === null ? { kind: "error" }
              : !demo || !model ? { kind: "no-model", admin: data.admin }
                : { kind: "ready", datasetId: demo.id, ranges: model.result.ranges, areaUnit: demo.areaUnit }
          } />
        </div>
        {demo?.stale && model && (
          <div className="mt-3">
            <StaleBanner datasetSlug={demo.slug} runRevision={model.run.revision} datasetRevision={demo.revision} isAdmin={data!.admin} />
          </div>
        )}
        {demo?.qualityState === "provisional" && <ProvisionalNote className="mt-3" />}
      </div>

      <section aria-labelledby="tentang" className="mx-auto grid max-w-6xl gap-8 px-5 py-24 sm:px-8 md:grid-cols-2 md:gap-16">
        <div>
          <p className="eyebrow text-sage-ink">Tentang</p>
          <h2 id="tentang" className="mt-4 font-display text-4xl leading-tight text-forest lg:text-5xl">
            Dari catatan kebun, jadi perkiraan yang <em>bisa dicek.</em>
          </h2>
        </div>
        <div className="space-y-4 self-end leading-relaxed">
          <p>
            CocoPredict menghitung hubungan antara umur pohon, luas lahan, dan hasil kelapa dari catatan petani.
            Setiap angka bisa ditelusuri sampai ke datanya.
          </p>
          <p>Kamu juga bisa melihat seberapa jauh perkiraannya meleset, supaya tahu kapan tidak perlu mempercayainya.</p>
          <Link href="/metodologi" className="link-line text-forest">
            Baca cara menghitungnya <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>

      <section id="cara-kerja" aria-labelledby="cara" className="on-dark scroll-mt-18 bg-forest text-ivory">
        <div className="grid lg:grid-cols-2">
          <div className="px-5 py-16 sm:px-8 lg:py-24 lg:pl-[max(2rem,calc((100vw-80rem)/2+2rem))] lg:pr-16">
            <h2 id="cara" className="font-display text-5xl">Cara <em>kerjanya</em></h2>
            <ol className="mt-10 border-t border-ivory/25">
              {STEPS.map(([number, title, text]) => (
                <li key={number} className="grid grid-cols-[3rem_1fr] border-b border-ivory/25 py-6">
                  <span className="pt-1.5 text-xs text-ochre-lite tnum">{number}</span>
                  <div>
                    <h3 className="font-display text-3xl">{title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-ivory/85">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="relative min-h-80 lg:min-h-full">
            <Image src="/images/tandan-kelapa-muda.webp" alt="Tandan kelapa muda hijau di antara pelepah daun"
              fill sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
          </div>
        </div>
      </section>

      <section aria-labelledby="jelajah" className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
        <p className="eyebrow text-sage-ink">Lebih dalam</p>
        <h2 id="jelajah" className="mt-4 font-display text-4xl text-forest sm:text-5xl">Lihat dari <em>dekat.</em></h2>
        <ul className="mt-10 grid gap-10 md:grid-cols-3 md:gap-6">
          {CARDS.map(card => (
            <li key={card.href} className="group relative">
              <div className="relative aspect-[4/3] overflow-hidden md:aspect-[4/5]">
                <Image src={card.image} alt={card.alt} fill sizes="(min-width: 768px) 33vw, 100vw"
                  className="object-cover transition-transform duration-700 group-hover:scale-105" />
              </div>
              <h3 className="mt-5 font-display text-3xl text-forest">
                <Link href={card.href} className="after:absolute after:inset-0">{card.title}</Link>
              </h3>
              <p className="mt-1 text-sm leading-relaxed">{card.text}</p>
              <span aria-hidden="true" className="link-line mt-2 text-forest">Buka →</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="tanya" className="border-t border-forest/15">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-24 sm:px-8 md:grid-cols-[1fr_1.4fr]">
          <div>
            <p className="eyebrow text-sage-ink">Tanya jawab</p>
            <h2 id="tanya" className="mt-4 font-display text-4xl text-forest sm:text-5xl">Yang sering <em>ditanyakan.</em></h2>
          </div>
          <div className="border-t border-forest/15">
            {questions(data).map(item => (
              <details key={item.q} name="faq" className="group border-b border-forest/15">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold text-forest [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <span aria-hidden="true" className="text-2xl font-light leading-none group-open:rotate-45">+</span>
                </summary>
                <p className="max-w-prose pb-6 text-sm leading-relaxed">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="ajakan" className="on-dark relative flex min-h-[30rem] items-start bg-forest text-ivory">
        <Image src="/images/pohon-kelapa-dan-langit.webp" alt="Pohon kelapa dilihat dari bawah dengan latar langit biru"
          fill sizes="100vw" className="object-cover object-left-top" />
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-charcoal/80 via-charcoal/50 to-transparent" />
        <div className="relative mx-auto w-full max-w-6xl px-5 py-16 sm:px-8">
          <h2 id="ajakan" className="max-w-md font-display text-5xl leading-tight">Sudah tahu umur dan luas <em>kebunmu?</em></h2>
          <p className="mt-4 max-w-sm">Bandingkan sampai tiga kemungkinan sekaligus.</p>
          <Link href="/prediksi" className="mt-8 inline-flex min-h-11 items-center gap-3 bg-ivory px-5 text-sm font-semibold text-forest hover:bg-paper">
            Coba prediksi <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>
    </>
  );
}
