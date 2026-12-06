import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Tag } from '../components/Badges';
import { PageHero } from '../components/Layout';
import { LogoMark } from '../components/SunMark';
import { Photo } from '../components/Photo';
import { Reveal } from '../components/Reveal';
import { useAsync } from '../hooks/useAsync';
import { api } from '../lib/api';
import { directionsUrl, fmt } from '../lib/format';
import { usePageTitle } from '../hooks/usePageTitle';

const checklist = {
  Shelter: ['Tent or rooftop tent', 'Sleeping bag rated 10° below forecast', 'Pad', 'Camp chair'],
  Kitchen: ['Stove + fuel', 'Rice (non-negotiable)', 'Cooler with ice', 'Water: 1 gal per person/day', 'Trash bags (pack it out)'],
  Rig: ['Tire deflator + compressor', 'Recovery kit', 'Spare tire + jack', 'Full tank'],
  Safety: ['First aid kit', 'Headlamp + spare batteries', 'Offline maps', 'GMRS radio'],
};
const allItems = Object.values(checklist).flat();
const KEY = 'sakalam:camp-checklist';

// Confetti for a fully packed bag: little suns, stars and dots in the flag colors, thrown up and out.
const confetti = Array.from({ length: 22 }, (_, i) => {
  const angle = (-170 + (i * 160) / 21) * (Math.PI / 180); // a fan across the top
  const reach = 150 + ((i * 53) % 130);
  return {
    dx: Math.round(Math.cos(angle) * reach),
    dy: Math.round(Math.sin(angle) * reach),
    spin: (i % 2 ? 1 : -1) * (180 + ((i * 47) % 240)),
    delay: (i % 5) * 40,
    color: ['text-araw', 'text-dahon-300', 'text-puti', 'text-araw', 'text-dahon'][i % 5],
    shape: ['★', '●', '✦', '★', '◆'][i % 5],
    size: ['text-xl', 'text-xs', 'text-lg', 'text-base', 'text-sm'][i % 5],
  };
});

function Checklist() {
  const [done, setDone] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '[]');
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(done));
    } catch {
      /* storage unavailable: checklist still works for this visit */
    }
  }, [done]);

  const toggle = (item: string) => setDone((d) => (d.includes(item) ? d.filter((x) => x !== item) : [...d, item]));
  const pct = Math.round((done.length / allItems.length) * 100);
  const packed = done.length === allItems.length;

  // Celebrate the moment the last item goes in (not when a saved, already-packed list loads).
  const [party, setParty] = useState(0);
  const wasPacked = useRef(packed);
  useEffect(() => {
    if (packed && !wasPacked.current) setParty((n) => n + 1);
    wasPacked.current = packed;
  }, [packed]);

  // Shaped like a backpack: haul loop, lid with a sewn patch, straps and buckles,
  // a zippered main compartment, side pockets and a front pocket.
  return (
    <div key={`hop-${party}`} className={`group/pack relative pt-10 ${party ? 'animate-[pack-hop_0.9s_var(--ease-trail)] motion-reduce:animate-none' : ''}`}>
      <p className="sr-only" aria-live="polite">
        {packed ? 'Everything is packed. You are ready to roll.' : ''}
      </p>
      {party > 0 && (
        <div aria-hidden className="pointer-events-none absolute top-24 left-1/2 z-20 motion-reduce:hidden">
          {confetti.map((c, i) => (
            <span
              key={i}
              className={`pack-confetti absolute ${c.color} ${c.size}`}
              style={{ '--dx': `${c.dx}px`, '--dy': `${c.dy}px`, '--spin': `${c.spin}deg`, animationDelay: `${c.delay}ms` } as React.CSSProperties}
            >
              {c.shape}
            </span>
          ))}
        </div>
      )}
      {/* Haul loop: lifts a little when you reach for the bag */}
      <div
        aria-hidden
        className="absolute top-0 left-1/2 h-16 w-32 -translate-x-1/2 rounded-t-full border-[12px] border-b-0 border-gubat-900 transition-transform duration-500 ease-(--ease-trail) group-hover/pack:-translate-y-1.5 motion-reduce:transition-none"
      />
      {(['left', 'right'] as const).map((side) => (
        <div
          key={side}
          aria-hidden
          className={`absolute top-36 bottom-20 hidden w-14 bg-gubat-700 md:block ${side === 'left' ? 'left-0 rounded-l-[2rem]' : 'right-0 rounded-r-[2rem]'}`}
        >
          <div className={`absolute inset-2 border border-dashed border-puti/15 ${side === 'left' ? 'rounded-l-[1.6rem] border-r-0' : 'rounded-r-[1.6rem] border-l-0'}`} />
          <div className="absolute inset-x-0 top-1/3 h-3 bg-gubat-900" />
          <div className="absolute inset-x-0 top-2/3 h-3 bg-gubat-900" />
        </div>
      ))}

      <div className="relative overflow-hidden rounded-t-[4rem] rounded-b-[2.75rem] bg-gubat text-puti shadow-[0_40px_80px_-40px_rgba(14,38,21,0.7)] md:mx-6">
        <div className="banig pointer-events-none absolute inset-0 text-puti opacity-[0.03]" />

        {/* Lid */}
        <div className="relative rounded-b-[2.5rem] bg-gubat-900 px-6 pt-7 pb-6 md:px-14">
          <div aria-hidden className="pointer-events-none absolute inset-3 rounded-t-[3.4rem] rounded-b-[2.1rem] border border-dashed border-puti/20" />
          <div className="relative flex flex-wrap items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-gubat ring-2 ring-puti/15 ring-offset-4 ring-offset-gubat-900">
                <LogoMark decorative className="h-11 w-11" />
              </div>
              <div>
                <p className="eyebrow text-dahon">{packed ? 'All packed · Handa na!' : 'Pack list · Saved on this device'}</p>
                <h3 key={String(packed)} className={`mt-1 text-3xl font-bold ${packed ? 'animate-[pack-pop_0.5s_var(--ease-trail)] text-araw motion-reduce:animate-none' : ''}`}>
                  {packed ? 'Tara na! Let’s roll.' : 'Ready to roll?'}
                </h3>
              </div>
            </div>
            <p key={pct} className="animate-[pack-pop_0.35s_var(--ease-trail)] font-display text-5xl font-extrabold text-araw tabular-nums motion-reduce:animate-none">
              {pct}%
            </p>
          </div>
          <div className="relative mt-6 h-1.5 overflow-hidden rounded-full bg-puti/10">
            <div className={`h-full rounded-full transition-all duration-500 ${packed ? 'bg-araw' : 'bg-dahon'}`} style={{ width: `${pct}%` }} />
          </div>
        </div>

        {/* Straps and buckles hanging off the lid */}
        <div aria-hidden className="relative h-0">
          {['left-[16%]', 'right-[16%]'].map((pos) => (
            <div key={pos} className={`absolute -top-4 ${pos} flex w-9 flex-col items-center`}>
              <div className="h-12 w-9 bg-gubat-900" />
              <div className={`-mt-1 h-7 w-12 rounded-md border-[3px] transition-colors duration-500 ${packed ? 'border-araw bg-araw/25' : 'border-abo bg-gubat-900'}`} />
            </div>
          ))}
        </div>

        {/* Zipper */}
        <div aria-hidden className="relative mx-6 mt-12 md:mx-14">
          <div className="border-t-2 border-dashed border-puti/25" />
          {/* The zipper closes as the bag fills: teeth lock behind the pull */}
          <div className="absolute top-0 left-0 h-0.5 rounded-full bg-araw transition-[width] duration-500 ease-(--ease-trail) motion-reduce:transition-none" style={{ width: `${pct}%` }} />
          <div
            className="absolute -top-[13px] flex -translate-x-1/2 flex-col items-center transition-[left] duration-500 ease-(--ease-trail) motion-reduce:transition-none"
            style={{ left: `${pct}%` }}
          >
            <div className="h-3 w-3 rounded-full border-2 border-abo" />
            <div className="-mt-0.5 h-6 w-3.5 origin-top rounded-b-full bg-araw transition-transform duration-300 group-hover/pack:rotate-12 motion-reduce:transition-none" />
          </div>
        </div>

        {/* Main compartment */}
        <div className="relative grid gap-6 px-6 pt-6 pb-6 sm:grid-cols-2 md:px-14 lg:grid-cols-4">
          {Object.entries(checklist).map(([group, items]) => {
            const groupDone = items.every((i) => done.includes(i));
            return (
            <fieldset key={group}>
              <legend className={`eyebrow transition-colors duration-300 ${groupDone ? 'text-araw' : 'text-dahon-300'}`}>
                {group}
                {groupDone && (
                  <span aria-hidden className="ml-1.5 inline-block animate-[pack-pop_0.4s_var(--ease-trail)] motion-reduce:animate-none">
                    ✓
                  </span>
                )}
                {groupDone && <span className="sr-only"> (all packed)</span>}
              </legend>
              <ul className="mt-2.5 space-y-1.5">
                {items.map((item) => (
                  <li key={item}>
                    <label className="flex cursor-pointer items-start gap-3 transition-transform duration-300 ease-(--ease-trail) hover:translate-x-1 motion-reduce:transition-none">
                      <input type="checkbox" checked={done.includes(item)} onChange={() => toggle(item)} className="mt-0.5 h-5 w-5 shrink-0 accent-dahon" />
                      <span className={`transition ${done.includes(item) ? 'text-puti/40 line-through' : 'text-puti/85'}`}>{item}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
            );
          })}
        </div>

        {/* Front pocket */}
        <div className="relative mx-4 mb-4 rounded-[2.25rem] bg-gubat-700 px-6 py-3.5 md:mx-8 md:px-10">
          <div aria-hidden className="pointer-events-none absolute inset-2.5 rounded-[1.8rem] border border-dashed border-puti/15" />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <p className="text-puti/75">
              {packed ? (
                <>
                  <span className="font-display font-semibold text-araw">Zipped up.</span> Bag’s by the door. See you at the trailhead.
                </>
              ) : (
                <>
                  <span className="font-display font-semibold text-puti">Front pocket:</span> snacks, sunscreen, permits and a spare lighter.
                </>
              )}
            </p>
            <button type="button" onClick={() => setDone([])} className="btn-ghost !px-4 !py-2 text-puti">
              Unpack all
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const accessNote = { '2WD': 'Any car', AWD: 'Gravel, some ruts', '4x4': 'Sand or deep ruts', 'Hike-in': 'On foot' } as const;

export default function Campsites() {
  usePageTitle('Campsites');
  const { data } = useAsync(() => api.campsites(), []);
  const tones = ['night', 'forest', 'dusk', 'dawn', 'forest'] as const;

  return (
    <>
      <PageHero scene="campsites" eyebrow="Campsites" tagalog="Kampo" icon="campsites" title={<>Where we sleep.</>}>
        Roadside pull-offs in the Adirondacks, a river bend in the Pine Barrens, sand under the tires on Long Island. These are the spots we keep
        coming back to.
      </PageHero>

      <section className="bg-surface py-8 md:py-10">
        <div className="mx-auto grid max-w-7xl gap-4 px-5 md:grid-cols-2 md:px-8 lg:grid-cols-3">
          {(data ?? []).map((c, i) => (
            <Reveal key={c.slug} delay={(i % 3) * 100}>
              <article className="group card flex h-full flex-col overflow-hidden">
                <Photo name={`camp-${c.slug}`} src={c.image} alt={`${c.name} campsite`} tone={tones[i % tones.length]} className="aspect-[5/2] lg:aspect-[7/2]" caption={`${c.region}, ${c.state}`} />
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Tag>{c.access} · {accessNote[c.access]}</Tag>
                    <Tag>{c.fee}</Tag>
                  </div>
                  <h2 className="mt-2.5 text-lg leading-tight font-bold text-heading">{c.name}</h2>
                  <p className="mt-0.5 text-xs text-ink-muted md:text-sm">
                    {c.sites} · {c.season}
                  </p>
                  <p className="mt-1.5 line-clamp-2 text-sm leading-snug text-ink/85">{c.summary}</p>
                  <ul className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {c.amenities.map((a) => (
                      <li key={a} className="flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-dahon" aria-hidden />
                        {a}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto flex flex-wrap items-center gap-4 pt-3 font-display text-sm font-semibold text-heading">
                    <a href={directionsUrl(c.coords)} target="_blank" rel="noreferrer" className="inline-flex min-h-6 items-center hover:underline">
                      Directions
                    </a>
                    {c.nearbyTrail && (
                      <Link to={`/trails/${c.nearbyTrail}`} className="inline-flex min-h-6 items-center hover:underline">
                        Nearby trail →
                      </Link>
                    )}
                    <span className="ml-auto text-xs font-normal text-ink-muted tabular-nums">{fmt.coords(c.coords)}</span>
                  </div>
                </div>
              </article>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="bg-surface-2 py-10 md:py-8 lg:py-16 xl:py-20">
        <div className="mx-auto max-w-7xl space-y-5 px-5 md:px-8 lg:space-y-10">
          {/* Compact on tablets so the heading and backpack fit one screen; laptops and desktops get room to breathe */}
          <Reveal className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between md:gap-10">
            <div>
              <p className="eyebrow flex items-center gap-3 text-heading">
                <span className="h-px w-8 bg-heading" />
                Before you go <span className="normal-case tracking-normal text-ink-muted italic">· Handa ka na ba?</span>
              </p>
              <h2 className="mt-2 text-2xl leading-tight font-bold tracking-tight text-heading md:text-3xl">The pack list we actually use.</h2>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-ink/80 md:text-right">
              Check things off as you load the rig. Progress saves on this device, so you can start Thursday and finish Friday night.
            </p>
          </Reveal>
          <Reveal>
            <Checklist />
          </Reveal>
        </div>
      </section>
    </>
  );
}
