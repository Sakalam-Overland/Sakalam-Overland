import type { RigSubmission } from '@shared/types';
import { useId, useState } from 'react';
import { ApiError, api } from '../lib/api';

/** Shrink a phone photo to a web-sized JPEG in the browser, so uploads are quick and small. */
async function resize(file: File, max = 1600): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}

const empty: RigSubmission = { nickname: '', vehicle: '', owner: '', email: '', mods: '', photo: '' };

/** "Send us your rig": a short form with a photo. The club reviews it, then adds it to the showcase. */
export function RigForm({ onClose }: { onClose: () => void }) {
  const [v, setV] = useState<RigSubmission>(empty);
  const [err, setErr] = useState<Record<string, string>>({});
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle');
  const id = useId();

  async function pick(file?: File) {
    if (!file) return;
    try {
      setV((s) => ({ ...s, photo: '' }));
      const photo = await resize(file);
      setV((s) => ({ ...s, photo }));
      setErr((e) => ({ ...e, photo: '' }));
    } catch {
      setErr((e) => ({ ...e, photo: "That file didn't open as a photo. Try a JPG or PNG." }));
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (v.nickname.trim().length < 2) found.nickname = 'Give your rig a name.';
    if (v.owner.trim().length < 2) found.owner = 'Tell us your name.';
    if (!/^\S+@\S+\.\S+$/.test(v.email)) found.email = 'Enter a valid email.';
    if (!v.photo) found.photo = 'Add a photo of your rig.';
    setErr(found);
    if (Object.keys(found).length) return;
    setState('sending');
    try {
      await api.submitRig(v);
      setState('done');
    } catch (error) {
      setState('idle');
      setErr(error instanceof ApiError ? { ...error.fields, form: error.message } : { form: 'Could not reach the server. Try again in a moment.' });
    }
  }

  if (state === 'done') {
    return (
      <div className="rounded-2xl bg-puti/5 p-5 text-center ring-1 ring-puti/10 md:p-6" role="status">
        <p className="eyebrow text-dahon-300">Salamat!</p>
        <p className="mt-2 font-display text-2xl font-bold">We got "{v.nickname}".</p>
        <p className="mt-2 text-sm text-puti/75">The crew takes a look and adds it to the showcase, usually within a few days.</p>
        <button type="button" onClick={onClose} className="btn-ghost mt-4 !px-4 !py-2 text-puti">
          Close
        </button>
      </div>
    );
  }

  const field = (k: 'nickname' | 'vehicle' | 'owner' | 'email' | 'mods', label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={`block ${k === 'mods' ? 'sm:col-span-2' : ''}`}>
      <span className="eyebrow text-dahon-300">{label}</span>
      <input
        className="field mt-1.5 py-2.5"
        value={v[k] ?? ''}
        onChange={(e) => setV((s) => ({ ...s, [k]: e.target.value }))}
        aria-invalid={!!err[k]}
        aria-describedby={err[k] ? `${id}-${k}` : undefined}
        {...props}
      />
      {err[k] && (
        <p id={`${id}-${k}`} className="mt-1.5 text-sm font-normal text-[#f2b8b5]">
          {err[k]}
        </p>
      )}
    </label>
  );

  return (
    <form onSubmit={submit} noValidate className="rounded-2xl bg-puti/5 p-4 text-left ring-1 ring-puti/10 md:p-6">
      <div className="grid gap-4 md:grid-cols-[14rem_1fr] md:gap-6">
        <div>
          <label className="block cursor-pointer">
            <span className="eyebrow text-dahon-300">Photo</span>
            <span
              className={`mt-1.5 grid aspect-[4/3] place-items-center overflow-hidden rounded-xl border-2 border-dashed text-center text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-araw ${
                err.photo ? 'border-[#f2b8b5]' : 'border-puti/25 hover:border-dahon/70'
              }`}
            >
              {v.photo ? (
                <img src={v.photo} alt="Your rig photo preview" className="h-full w-full object-cover" />
              ) : (
                <span className="px-3 text-puti/75">
                  <span className="block font-display font-semibold text-puti">Choose a photo</span>
                  A landscape shot of the whole rig works best.
                </span>
              )}
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} aria-describedby={err.photo ? `${id}-photo` : undefined} />
            </span>
          </label>
          {err.photo && (
            <p id={`${id}-photo`} className="mt-1.5 text-sm font-normal text-[#f2b8b5]">
              {err.photo}
            </p>
          )}
        </div>
        <div className="grid content-start gap-3.5 sm:grid-cols-2">
          {field('nickname', 'Rig name', { placeholder: 'e.g. Kalabaw' })}
          {field('vehicle', 'Vehicle', { placeholder: 'Year, make and model' })}
          {field('owner', 'Your name', { autoComplete: 'name', placeholder: 'First name, last initial' })}
          {field('email', 'Email', { type: 'email', autoComplete: 'email', placeholder: 'name@example.com' })}
          {field('mods', 'Mods (optional)', { placeholder: '3" lift, winch, roof-top tent' })}
        </div>
      </div>
      {err.form && (
        <p className="mt-4 rounded-xl bg-[#b3261e]/25 px-4 py-3 text-sm font-normal text-[#f2b8b5]" role="alert">
          {err.form}
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
        <button type="button" onClick={onClose} className="btn-ghost !px-4 !py-2 text-puti">
          Cancel
        </button>
        <button type="submit" className="btn-sun !px-5 !py-2.5" disabled={state === 'sending'}>
          {state === 'sending' ? 'Sending…' : 'Send my rig'}
        </button>
      </div>
    </form>
  );
}
