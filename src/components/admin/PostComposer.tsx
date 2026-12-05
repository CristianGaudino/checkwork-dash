"use client";

import { useEffect, useState } from "react";
import { Field, adminButton, adminButtonQuiet, adminInput } from "@/components/admin/kit";
import { CarPicker } from "@/components/admin/CarPicker";
import { Select } from "@/components/Select";
import { Stepper, useStepFade, useStepHeading } from "@/components/leads/Stepper";
import { CalendarIcon, CheckIcon, EyeIcon, MegaphoneIcon } from "@/components/stock/icons";
import { Sheet } from "@/components/Sheet";
import { CropIcon, PhotoEditor } from "@/components/admin/PhotoEditor";
import type { CarCard } from "@/lib/admin/car-cards";
import { AD_PLATFORMS, AD_PLATFORM_LABELS, FORMAT_LABELS, FORMAT_LIMITS, LAYOUT_LABELS, NETWORKS, POST_LIMITS, PUBLISH_MODE, STORY_LAYOUTS, formatsFor, type Network, type PostFormat, type StoryLayout } from "@/lib/admin/networks";
import { AIWriter, WRITING } from "@/components/admin/AIWriter";
import { MediaUpload } from "@/components/admin/MediaUpload";
import { PostPreview, PreviewTabs } from "@/components/admin/PostPreview";
import type { MediaItem } from "@/lib/admin/collections";
import { slugId } from "@/lib/admin/stock-admin-pure";
import { press } from "@/components/ui";
import { SubmitButton } from "@/components/admin/SubmitButton";
import { BrandIcon } from "@/components/admin/BrandIcon";

// The page sends the cars as small cards (CarPicker); the chosen car's photos and suggested text are asked for when it is chosen (`load`), so the page
// stays small with any size of stock.
export type ComposerCar = { slug: string; title: string; photos: { src: string; width: number; height: number }[]; text: Record<Network, string>; byFormat: Record<PostFormat, Record<Network, string>>; price: string; was?: string };
// What the composer needs of a library file.
export type LibraryFile = Pick<MediaItem, "id" | "kind" | "src" | "name" | "durationSec" | "carSlug">;
// A saved draft or scheduled post, to edit (its edit page): `when` is its time as datetime-local wants it, in Irish time, when it is scheduled.
// `noCar`: a post that is not about a car. `texts`: its twin's own words, for a pair made together (#313).
export type ComposerPost = { id: string; network: Network; format: PostFormat; layout?: StoryLayout; photos: string[]; video?: string; text: string; when?: string; noCar?: boolean; texts?: Partial<Record<Network, string>> };

const STEPS = ["Choose a car", "Where to post", "Words and photos", "Check and post"];
// Now, as datetime-local wants it (this device's time). Only read once "Later" is picked, so never on the server.
const localNow = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const card = (on: boolean) => `rounded-card border bg-card text-left ${on ? "border-accent ring-2 ring-accent" : "border-hairline"} ${press}`;
const chip = (on: boolean) => `inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-meta font-medium ${on ? "border-accent bg-accent text-on-accent" : "border-control bg-card text-text"} ${press}`;

// A post (and its ad) in four steps, one per screen on a phone: pick the car from photo cards, pick where it goes (Facebook and Instagram
// together, #301: one post for each, saved as their own records, as the networks, the calendar and the figures count them), edit the
// suggested text and photos, then choose when. The preview sits beside the steps on a wide screen; on a phone it comes in the last step, and behind Preview before it. Every field stays in
// one form, so going back keeps what was typed; `action` is a server action and validates every field. With `post` it opens filled in from
// that saved post, on its words and photos, and saving updates it. "Not about a car" (opening hours, a holiday, team news) skips the car:
// the words are the dealer's own (AI writes from the dealer's facts only) and the photos come from the library or this device.
// `held`: the networks that hold posts now (TikTok with the dealer's real account, until TikTok approves us), which the last step says.
export function PostComposer({ cars, initialSlug, initialFormat = "post", initialLayout, post, library, held = [], action, load }: { cars: CarCard[]; initialSlug: string; initialFormat?: PostFormat; initialLayout?: StoryLayout; post?: ComposerPost; library: LibraryFile[]; held?: Network[]; action: (data: FormData) => void | Promise<void>; load: (slug: string) => Promise<ComposerCar | null> }) {
  const start = cars.some((c) => c.slug === initialSlug) ? initialSlug : "";
  const [noCar, setNoCar] = useState(Boolean(post?.noCar));
  const [step, setStep] = useState(start || noCar ? (post ? 2 : 1) : 0);
  const [slug, setSlug] = useState(start);
  const subject = Boolean(slug) || noCar; // a car, or none, is chosen: the steps after the first and the preview are open
  const [networks, setNetworks] = useState<Network[]>(NETWORKS.filter((n) => n === (post?.network ?? "Facebook") || post?.texts?.[n] !== undefined));
  const network = networks[0] ?? "Facebook"; // the first picked: its text is in the box, its shapes in the photo editor
  // A format the network takes: an older TikTok photo draft opens as a video.
  const startFormat = post?.format ?? initialFormat;
  const [format, setFormat] = useState<PostFormat>(formatsFor(network, !noCar).includes(startFormat) ? startFormat : formatsFor(network, !noCar)[0]);
  const [shown, setShown] = useState<Network>(networks[0] ?? "Facebook"); // the preview on show when it goes on two networks
  const [layoutPick, setLayout] = useState<StoryLayout | undefined>(post?.layout ?? initialLayout);
  const [video, setVideo] = useState(post?.video ?? "");
  const [added, setAdded] = useState<string[]>(post?.photos ?? []); // library photos picked or just uploaded, and a saved post's own (an edited copy among them)
  const [loaded, setLoaded] = useState<ComposerCar | null>(null);
  useEffect(() => {
    if (!slug) return;
    let live = true; // a slower answer for a car chosen earlier never replaces the current one
    load(slug).then((c) => live && setLoaded(c));
    return () => {
      live = false;
    };
  }, [slug, load]);
  const car = loaded && slug && slugId(loaded.slug) === slugId(slug) ? loaded : undefined; // by id: the car may have been edited since
  const layout = layoutPick ?? (car?.was ? "price-drop" : "just-in"); // a reduced car's story starts as a price drop (#301)
  const limits = FORMAT_LIMITS[format];
  // A story is a few words over the photo, led by the layout; the other formats start from the car's facts for this network.
  const storyLine = car ? (layout === "price-drop" && car.was ? `Now ${car.price}, was ${car.was}.` : `${car.price}.`) : "";
  const suggestionFor = (n: Network) => (car ? (format === "story" ? [`${LAYOUT_LABELS[layout]}: ${car.title}.`, storyLine].filter(Boolean).join("\n") : car.byFormat[format][n]) : "");
  const suggestion = suggestionFor(network);
  // The text follows the suggestion until the dealer types; "Use the suggestion" brings it back.
  const [typed, setTyped] = useState<string | null>(post?.text ?? null);
  const [busy, setBusy] = useState(false); // hide "Use the suggestion" mid-write: remounting the writer would leave its AI text unlabelled
  const [writer, setWriter] = useState(0); // a new key drops the AI writer's draft, so the suggestion is not labelled as AI
  const text = typed ?? suggestion;
  // Each network's words: what was typed goes on every one; untouched, each has its own suggestion (a link on Facebook, Link in bio on Instagram).
  // A saved pair (#313) keeps each network's own words: the twin's have their own box (`own`) until the car changes.
  const [own, setOwn] = useState<Partial<Record<Network, string>>>(post?.texts ? { ...post.texts, [post.network]: post.text } : {});
  const textFor = (n: Network) => (n !== network && own[n] !== undefined ? own[n] : (typed ?? suggestionFor(n)));
  const owned = networks.filter((n) => n !== network && own[n] !== undefined);
  // A draft saved without photos starts with the same ones a new post does (#301).
  const [chosen, setChosen] = useState<string[] | null>(post?.photos?.length ? post.photos : null);
  // Pictures come from the car's own photos and the dealer's library (the photos of this car first). A reel has no pictures, only its video.
  const ofCar = (m: LibraryFile) => Boolean(slug && m.carSlug && slugId(m.carSlug) === slugId(slug)); // by id: an edit gives the car a new slug
  const mine = library.filter((m) => m.kind === "image").sort((a, b) => Number(ofCar(b)) - Number(ofCar(a)));
  const videos = library.filter((m) => m.kind === "video" && (m.durationSec ?? 0) <= limits.maxSeconds);
  const ready = Boolean(car) || noCar; // what the words and photos step needs is here
  const carPhotos = car?.photos.map((p) => p.src) ?? [];
  const pool = [...carPhotos, ...mine.map((m) => m.src)];
  const photos = !ready || !limits.photos[1] ? [] : (chosen ?? [...added, ...carPhotos.slice(0, format === "carousel" ? 3 : 1)]).filter((src) => pool.includes(src) || added.includes(src)).slice(0, limits.photos[1]);
  const clip = limits.video && videos.some((v) => v.src === video) ? video : "";
  const holds = held.includes(network) && PUBLISH_MODE[network][format] === "prepare";
  const [later, setLater] = useState(Boolean(post?.when));
  const [editing, setEditing] = useState<string | null>(null); // the photo open in the crop and rotate editor
  const [ad, setAd] = useState(false);
  // An ad starts with the post and is a car's ad on Meta or Google: only for a car's Facebook or Instagram post that goes out now.
  const adOk = !later && Boolean(car) && !networks.includes("TikTok");
  const picked = cars.find((c) => c.slug === slug);

  const heading = useStepHeading(step);
  const fade = useStepFade(step);

  const canNext = step === 0 ? subject : step === 1 ? networks.length > 0 : step === 2 ? Boolean(ready && text.trim() && (format === "reel" ? clip : photos.length >= limits.photos[0])) : true;
  // Facebook and Instagram go together; TikTok (a video, and held until it approves us where it is live) goes on its own. A network that
  // does not take the format moves to its first (TikTok: a video).
  const formats = (n: Network) => formatsFor(n, !noCar);
  const pick = (n: Network) => {
    const next = networks.includes(n) ? networks.filter((x) => x !== n) : n === "TikTok" ? [n] : [...networks.filter((x) => x !== "TikTok"), n];
    const ordered = NETWORKS.filter((x) => next.includes(x));
    setNetworks(ordered);
    // A pair's first network taken off or put back: the box takes that network's own words, and keeps the ones it had.
    if (ordered[0] && ordered[0] !== network && own[ordered[0]] !== undefined) {
      setOwn((o) => ({ ...o, [network]: text }));
      setTyped(own[ordered[0]]!);
    }
    if (next[0] && !formats(next[0]).includes(format)) setFormat(formats(next[0])[0]);
    setChosen(null);
  };
  // Not about a car: no car's words or photos, and no story (its layouts are a car's).
  const pickNoCar = () => {
    if (!noCar) {
      setNoCar(true);
      setSlug("");
      setTyped(null);
      setOwn({});
      setChosen(null);
      setAdded((a) => a.filter((s) => !post?.photos?.includes(s)));
      if (format === "story") setFormat("post");
    }
    setStep(1);
  };

  // The preview with that network's own words: beside the steps on a wide screen, in the last step and behind Preview on a phone. On
  // Facebook and Instagram together, one at a time behind two tabs.
  const tab = networks.includes(shown) ? shown : network;
  const previews = networks.length > 0 && (
    <PreviewTabs networks={networks} shown={tab} onShow={setShown}>
      <PostPreview network={tab} format={format} layout={layout} text={textFor(tab)} photos={photos} video={clip || undefined} title={picked?.title ?? ""} price={car?.price} was={car?.was} />
    </PreviewTabs>
  );

  return (
    <form action={action} className="grid grid-cols-1 gap-6 wide:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] wide:grid-rows-[auto_1fr]">
      {/* Until a car (or none) is picked there is no preview, so the cars take the full width. */}
      <div className={`flex min-w-0 flex-col gap-5 ${subject ? "" : "wide:col-span-2"}`}>
        <Stepper titles={STEPS} step={step} headingRef={heading} />
        {post && <input type="hidden" name="id" value={post.id} />}
        <input type="hidden" name="carSlug" value={slug} />
        {networks.map((n) => <input key={n} type="hidden" name="network" value={n} />)}
        {networks.slice(1).map((n) => <input key={n} type="hidden" name={`text-${n}`} value={textFor(n)} />)}
        <input type="hidden" name="format" value={format} />
        <input type="hidden" name="layout" value={layout} />
        <input type="hidden" name="video" value={clip} />
        <input type="hidden" name="timing" value={later ? "later" : "now"} />
        {photos.map((src) => <input key={src} type="hidden" name="photos" value={src} />)}

        {/* The car stays in view after step 1, with the way back to change it, so nobody loses track of what they are posting. */}
        {picked && step > 0 && (
          <div className="flex items-center gap-3 rounded-card border border-hairline bg-row-alt p-2 pr-3">
            <span aria-hidden="true" className="size-14 shrink-0 overflow-hidden rounded-control bg-photo-bg">
              {picked.photo && <img src={picked.photo} alt="" className="size-full object-cover" />}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="line-clamp-2 font-medium">{picked.title}</span>
              <span className="text-meta text-text-2">{picked.price}</span>
            </span>
            <button type="button" onClick={() => setStep(0)} className={`${adminButtonQuiet} px-3`}>
              Change car
            </button>
          </div>
        )}
        {noCar && step > 0 && (
          <div className="flex items-center gap-3 rounded-card border border-hairline bg-row-alt p-2 pr-3">
            <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-control bg-card text-text-2">
              <MegaphoneIcon className="size-6" />
            </span>
            <span className="min-w-0 flex-1 font-medium">Not about a car</span>
            <button type="button" onClick={() => setStep(0)} className={`${adminButtonQuiet} px-3`}>
              Change
            </button>
          </div>
        )}

        <section hidden={step !== 0} className={`flex flex-col gap-4 ${fade}`}>
          <button type="button" aria-pressed={noCar} onClick={pickNoCar} className={`${card(noCar)} flex min-h-16 w-full items-center gap-3 p-2 pr-3 sm:w-[calc(50%-0.25rem)]`}>
            <span aria-hidden="true" className="grid h-12 w-16 shrink-0 place-items-center rounded-control bg-row-alt text-text-2">
              <MegaphoneIcon className="size-6" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-meta font-medium">Not about a car</span>
              <span className="text-meta text-text-2">Opening hours, holidays, team news</span>
            </span>
          </button>
          <CarPicker
            cars={cars}
            value={slug}
            onPick={(next) => {
              setNoCar(false);
              if (next !== slug) {
                setSlug(next);
                setTyped(null);
                setOwn({});
                setChosen(null);
                setAdded((a) => a.filter((s) => !post?.photos?.includes(s))); // the saved post's photos are of its old car; library ones stay in `mine`
              }
              setStep(1);
            }}
          />
        </section>

        <section hidden={step !== 1} className={`flex flex-col gap-3 ${fade}`}>
          <p id="where-hint" className="text-meta text-text-2">{post?.texts ? "Take one off and its post stays as it is, on its own." : "Pick one, or Facebook and Instagram together."}</p>
          <div role="group" aria-label="Where" aria-describedby="where-hint" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {NETWORKS.map((n) => (
              <button key={n} type="button" role="checkbox" aria-checked={networks.includes(n)} onClick={() => pick(n)} className={`${card(networks.includes(n))} flex min-h-14 items-center justify-between gap-3 px-4 text-body font-medium`}>
                <span className="inline-flex items-center gap-2"><BrandIcon name={n} className="size-5" />{n}</span>
                {networks.includes(n) && <CheckIcon className="shrink-0 size-4 text-accent-text" />}
              </button>
            ))}
          </div>
          <div role="radiogroup" aria-label="Format" className="grid grid-cols-2 gap-2 max-sm:[&>*]:justify-center sm:flex sm:flex-wrap">
            {formats(network).map((f) => (
              <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => { setFormat(f); setChosen(null); }} className={chip(format === f)}>
                {FORMAT_LABELS[f]}
              </button>
            ))}
          </div>
        </section>

        <section hidden={step !== 2} className={`flex flex-col gap-4 ${fade}`}>
          {format === "story" && (
            <div role="radiogroup" aria-label="Story layout" className="flex flex-wrap gap-2">
              {STORY_LAYOUTS.map((l) => (
                <button key={l} type="button" role="radio" aria-checked={layout === l} onClick={() => setLayout(l)} className={chip(layout === l)}>
                  {LAYOUT_LABELS[l]}
                </button>
              ))}
            </div>
          )}
          <Field label={owned.length ? `${network} text` : "Text"}>
            <textarea name="text" rows={7} maxLength={POST_LIMITS.text} required value={text} placeholder={noCar ? "What is it about?" : car ? undefined : "Loading the suggested text"} aria-busy={busy || undefined} onChange={(e) => setTyped(e.target.value)} className={`${adminInput} h-auto py-2 ${WRITING}`} />
          </Field>
          <AIWriter key={writer} task="post" format={format} noCar={noCar} text={text} request={() => (slug ? { task: "post", carSlug: slug, network, format, ...(format === "story" && { layout }) } : noCar ? { task: "post", topic: text, network, format } : null)} onText={(t) => setTyped(t)} onBusy={setBusy} />
          {owned.map((n) => (
            <Field key={n} label={`${n} text`}>
              <textarea rows={7} maxLength={POST_LIMITS.text} required value={own[n]} onChange={(e) => setOwn((o) => ({ ...o, [n]: e.target.value }))} className={`${adminInput} h-auto py-2`} />
            </Field>
          ))}
          {!busy && typed !== null && typed !== suggestion && suggestion && (
            <button type="button" onClick={() => { setTyped(null); setWriter((w) => w + 1); }} className="-mt-3 min-h-11 self-start text-meta font-medium text-accent-text underline">
              Use the suggestion
            </button>
          )}
          {ready && limits.photos[1] > 0 && (
            <fieldset className="flex min-w-0 flex-col gap-2">
              <legend className="mb-2 text-meta font-medium">
                {format === "carousel" ? `Photos, ${limits.photos[0]} to ${limits.photos[1]}` : format === "story" ? "Photo" : `Photos, up to ${limits.photos[1]}`}
                <span className="font-normal text-text-2">. Tap to pick</span>
              </legend>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {[...added, ...pool].filter((src, i, all) => all.indexOf(src) === i).map((src) => {
                  const on = photos.includes(src);
                  return (
                    <span key={src} className="relative size-20 shrink-0">
                      <button
                        type="button"
                        aria-pressed={on}
                        aria-label={on ? "Remove photo" : "Add photo"}
                        onClick={() => setChosen(on ? photos.filter((x) => x !== src) : limits.photos[1] === 1 ? [src] : [...photos, src].slice(0, limits.photos[1]))}
                        className={`size-full overflow-hidden rounded-control border-2 bg-photo-bg ${on ? "border-accent" : "border-transparent"} ${press}`}
                      >
                        <img src={src} alt="" className="size-full object-cover" />
                      </button>
                      {on && (
                        <span aria-hidden="true" className="pointer-events-none absolute right-1 top-1 inline-flex size-5 items-center justify-center rounded-full bg-accent text-on-accent">
                          <CheckIcon className="shrink-0 size-3" />
                        </span>
                      )}
                      {on && (
                        <button type="button" aria-label={`Crop and rotate photo ${photos.indexOf(src) + 1}`} aria-expanded={editing === src} onClick={() => setEditing(editing === src ? null : src)} className={`absolute bottom-0 left-0 inline-flex size-11 items-center justify-center ${press}`}>
                          {/* 44px hit area, 32px visible circle */}
                          <span className="inline-flex size-8 items-center justify-center rounded-full bg-card/90 text-text shadow-sm">
                            <CropIcon className="size-4" />
                          </span>
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
              {editing && photos.includes(editing) && (
                <PhotoEditor
                  key={`${editing} ${network} ${format}`}
                  src={editing}
                  network={network}
                  format={format}
                  carSlug={slug}
                  onCancel={() => setEditing(null)}
                  onDone={(next) => {
                    // The edited copy takes the original's place in the post, in the same position.
                    setAdded((a) => [next, ...a]);
                    setChosen(photos.map((x) => (x === editing ? next : x)));
                    setEditing(null);
                  }}
                />
              )}
              <MediaUpload accept="image/jpeg,image/png,image/webp" carSlug={slug} label="Add a photo from this device" onAdded={(m) => { if (m.kind === "image") { setAdded((a) => [m.src, ...a]); setChosen((c) => (limits.photos[1] === 1 ? [m.src] : [...(c ?? photos), m.src].slice(0, limits.photos[1]))); } }} />
            </fieldset>
          )}
          {ready && limits.video && format === "reel" && (
            <fieldset className="flex min-w-0 flex-col gap-2">
              <legend className="mb-2 text-meta font-medium">Video, up to {limits.maxSeconds} seconds</legend>
              {videos.length > 0 && (
                <div role="radiogroup" aria-label="Video" className="flex flex-wrap gap-2">
                  {videos.map((v) => (
                    <button key={v.id} type="button" role="radio" aria-checked={clip === v.src} onClick={() => setVideo(v.src)} className={chip(clip === v.src)}>
                      {v.name}
                    </button>
                  ))}
                </div>
              )}
              <MediaUpload accept="video/mp4,video/quicktime" carSlug={slug} label="Add a video from this device" onAdded={(m) => m.kind === "video" && setVideo(m.src)} />
            </fieldset>
          )}
        </section>

      </div>

      {/* Beside the steps from 1024px once a car is chosen, across both rows; on a phone, at the top of the last step, so the post is seen
          before it is sent. */}
      <figure aria-label="Preview" className={`${step === 3 ? "flex" : "hidden"} ${subject ? "wide:flex" : "wide:hidden"} min-w-0 flex-col gap-4 self-start overflow-hidden rounded-card border border-hairline bg-card pb-4 wide:sticky wide:top-24 wide:col-start-2 wide:row-span-2 wide:row-start-1`}>
        <figcaption className="flex items-center gap-1.5 px-4 pt-3 text-meta font-medium"><BrandIcon name={networks.join(" ")} />{networks.join(" and ")}{format !== "post" && ` ${FORMAT_LABELS[format].toLowerCase()}`}</figcaption>
        {previews}
      </figure>

      {/* Step 1 has no buttons (picking a car moves on), so nothing here either. */}
      <div className={`${step > 0 ? "flex" : "hidden"} min-w-0 flex-col gap-5 self-start wide:col-start-1`}>
        <section hidden={step !== 3} className={`flex flex-col gap-4 ${fade}`}>
          <div role="radiogroup" aria-label="When" className="grid grid-cols-[repeat(auto-fit,minmax(min(8rem,100%),1fr))] gap-3">
            {/* Now and Later, so "Post now" is said once, on the button that sends it (#301). */}
            {([[false, "Now"], [true, "Later"]] as const).map(([on, label]) => (
              <button key={label} type="button" role="radio" aria-checked={later === on} onClick={() => setLater(on)} className={`${card(later === on)} flex min-h-14 items-center gap-2 whitespace-nowrap px-3 text-body font-medium sm:px-4`}>
                {on && <CalendarIcon className="size-5 shrink-0" />}
                {label}
              </button>
            ))}
          </div>
          {later && (
            <Field label="Date and time">
              {/* A scheduled post opens with Later on, so this is drawn on the server too: its `min` is a moment older there, and nothing hangs on it. */}
              <input name="when" type="datetime-local" required min={localNow()} defaultValue={post?.when} suppressHydrationWarning className={`${adminInput} w-60`} />
            </Field>
          )}
          {holds && <p className="text-meta text-text-2">It is saved and goes out once {network} approves us.</p>}
          {adOk && (
            <label className="flex min-h-11 items-start gap-3 py-1">
              <input type="checkbox" name="ad" checked={ad} onChange={(e) => setAd(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-accent" />
              <span className="flex flex-col">
                <span className="text-body">Also run it as an ad</span>
                <span className="text-meta text-text-2">You pay to show it to more people near you. It never spends more than the budget you set.</span>
              </span>
            </label>
          )}
          {ad && adOk && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Ad platform">
                <Select name="platform" label="Ad platform" defaultValue={AD_PLATFORMS[0]} options={AD_PLATFORMS.map((p) => [p, AD_PLATFORM_LABELS[p]] as const)} />
              </Field>
              <Field label="Budget (€)">
                <input name="budgetEur" type="number" inputMode="numeric" min={POST_LIMITS.budgetMin} max={POST_LIMITS.budgetMax} defaultValue={POST_LIMITS.budgetDefault} className={adminInput} />
              </Field>
            </div>
          )}
        </section>

        {/* Bottom right, the main button right-most, where a thumb and the eye end up. */}
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-hairline pt-4">
          {/* On a phone the post is seen before the last step too (#300): Preview opens it in a sheet, on the left, away from Next. */}
          {ready && step > 0 && step < STEPS.length - 1 && (
            <span className="mr-auto wide:hidden">
              <Sheet
                title="Preview"
                closeLabel="Close"
                trigger={(open) => (
                  <button type="button" aria-haspopup="dialog" onClick={open} className={`${adminButtonQuiet} px-3`}>
                    <EyeIcon className="size-4 shrink-0" />
                    Preview
                  </button>
                )}
              >
                <div className="flex flex-col gap-4 overflow-y-auto pb-[calc(1.5rem+env(safe-area-inset-bottom))]">{previews}</div>
              </Sheet>
            </span>
          )}
          <button type="button" onClick={() => setStep(step - 1)} className={adminButtonQuiet}>
            Back
          </button>
          {step < STEPS.length - 1 ? (
            <button type="button" disabled={!canNext} onClick={() => setStep(step + 1)} className={`${adminButton} disabled:opacity-50`}>
              Next
            </button>
          ) : (
            <>
              <SubmitButton name="intent" value="draft" formNoValidate className={adminButtonQuiet}>Save draft</SubmitButton>
              <SubmitButton name="intent" value="publish" className={adminButton}>{later ? "Schedule" : "Post now"}</SubmitButton>
            </>
          )}
        </div>
      </div>
    </form>
  );
}
