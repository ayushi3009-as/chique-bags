"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, CreditCard, Gift, Lock } from "lucide-react";
import { useCart, useToast } from "@/components/providers";
import CouponBox from "@/components/store/CouponBox";
import PriceSummary from "@/components/store/PriceSummary";
import { usePricing } from "@/components/store/usePricing";
import { hasAutoName } from "@/lib/guest-account";
import { payWithRazorpay, preloadRazorpay, type PaymentSession } from "@/lib/razorpay-client";
import { GIFT_NOTE_MAX, giftBoxLabels } from "@/lib/gift";
import { nameWithColour } from "@/lib/product-name";
import { cn, formatINR } from "@/lib/utils";

/** Razorpay wants a country code: turn 98765 43210 into +919876543210. */
function toE164(phone: string): string {
  const d = phone.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) return d;
  return d.length === 10 ? `+91${d}` : d.length === 12 && d.startsWith("91") ? `+${d}` : d;
}

interface Addr { id?: string; name: string; phone: string; line1: string; line2: string; city: string; state: string; pincode: string }
const EMPTY: Addr = { name: "", phone: "", line1: "", line2: "", city: "", state: "", pincode: "" };

interface Props {
  user: { id: string; name: string; email: string; phone: string | null } | null;
  addresses: Addr[];
  gift: { enabled: boolean; fee: number; image: string };
  onlineAvailable: boolean;
  simulated: boolean;
  testMode?: boolean;
}

/** The private link token that lets a guest back into their own order. Signed-in customers don't need one. */
const guestQ = (token?: string | null) => (token ? `&t=${encodeURIComponent(token)}` : "");

export default function CheckoutClient({ user, addresses, gift, onlineAvailable, simulated, testMode = false }: Props) {
  const cart = useCart();
  const toast = useToast();
  const router = useRouter();

  const [coupon, setCoupon] = useState<string | null>(null);
  const [pinState, setPinState] = useState<"idle" | "checking" | "ok" | "invalid" | "unknown">("idle");
  const [selected, setSelected] = useState<string | "new">(addresses[0]?.id ?? "new");
  const [form, setForm] = useState<Addr>({ ...EMPTY, name: user && !hasAutoName(user) ? user.name : "", phone: user?.phone ?? "" });
  const [saveAddress, setSaveAddress] = useState(true);
  // Gift boxes: none, one for the whole bag, or (when there is more than one item) one for each item. Every box has its own card.
  const [giftOn, setGiftOn] = useState(false);
  const [giftEach, setGiftEach] = useState(false);
  const [giftNotes, setGiftNotes] = useState<string[]>([]);
  const units = cart.items.reduce((n, i) => n + i.quantity, 0);
  const giftBoxes = !giftOn ? 0 : giftEach && units > 1 ? units : 1;
  const boxLabels = giftBoxLabels(cart.items.map((i) => ({ name: i.variantName ? `${i.name} (${i.variantName})` : i.name, quantity: i.quantity })), giftBoxes);
  const noteAt = (i: number) => giftNotes[i] ?? "";
  const setNoteAt = (i: number, value: string) => setGiftNotes((prev) => Array.from({ length: Math.max(prev.length, i + 1) }, (_, k) => (k === i ? value : prev[k] ?? "")));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [testPay, setTestPay] = useState<{ orderId: string; token: string | null } | null>(null);
  // An order created here but not yet paid, so pressing the button again resumes it rather than creating a duplicate.
  const pendingRef = useRef<{ sig: string; orderId: string; token: string | null } | null>(null);

  // The cart is priced again when the customer signs in, because some coupons only work for a signed-in account.
  const { data, error } = usePricing(cart.items, coupon, cart.ready, giftBoxes, user?.id);

  // The email is optional. With one, the order confirmation and updates are emailed. Verifying it with a 6-digit code is
  // a further option: it signs the customer in (creating their account if they are new) so they can use coupons and track
  // the order; otherwise they order as a guest.
  const [email, setEmail] = useState(user?.email ?? "");
  const emailLooksOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  // `forEmail` is the address the code was sent to.
  const [otp, setOtp] = useState<{ step: "idle" | "sending" | "sent" | "checking" | "signedin"; code: string; forEmail: string; cooldown: number; error: string | null }>({
    step: "idle", code: "", forEmail: "", cooldown: 0, error: null,
  });
  const normEmail = email.trim().toLowerCase();
  // Fine when signed in, left empty, or a valid address; only a half-typed address blocks the order.
  const emailOk = Boolean(user) || normEmail === "" || emailLooksOk;

  useEffect(() => {
    if (otp.cooldown <= 0) return;
    const t = setTimeout(() => setOtp((o) => ({ ...o, cooldown: Math.max(0, o.cooldown - 1) })), 1000);
    return () => clearTimeout(t);
  }, [otp.cooldown]);

  // When the page learns the customer is signed in, use their saved address if they have one.
  const wasGuest = useRef(!user);
  useEffect(() => {
    if (user && wasGuest.current) {
      wasGuest.current = false;
      if (addresses.length > 0) setSelected(addresses[0].id!);
      setOtp({ step: "idle", code: "", forEmail: "", cooldown: 0, error: null });
    }
  }, [user, addresses]);

  function onEmailChange(value: string) {
    setEmail(value);
    // Changing the address after asking for a code starts the verification again.
    if (otp.step !== "idle" && value.trim().toLowerCase() !== otp.forEmail) setOtp({ step: "idle", code: "", forEmail: "", cooldown: 0, error: null });
  }

  async function sendCode() {
    if (!emailLooksOk || otp.cooldown > 0) return;
    setOtp((o) => ({ ...o, step: "sending", error: null }));
    const r = await post("/api/auth/email-code", { email: email.trim() });
    if (r.res.ok) setOtp((o) => ({ ...o, step: "sent", code: "", forEmail: normEmail, cooldown: 30, error: null }));
    else setOtp((o) => ({ ...o, step: o.forEmail === normEmail ? "sent" : "idle", error: r.body.error ?? "We couldn't send the code. Please try again." }));
  }

  async function verifyCode() {
    if (otp.code.length !== 6) return;
    setOtp((o) => ({ ...o, step: "checking", error: null }));
    const r = await post("/api/auth/email-login", { email: email.trim(), code: otp.code });
    if (r.res.ok) {
      setOtp((o) => ({ ...o, step: "signedin", code: "", error: null }));
      router.refresh(); // the page now knows who is signed in
    } else setOtp((o) => ({ ...o, step: "sent", error: r.body.error ?? "That code didn't work. Please try again." }));
  }

  // Razorpay's script is slow on some connections: start fetching it as soon as checkout opens.
  useEffect(() => { if (onlineAvailable && !simulated) preloadRazorpay(); }, [onlineAvailable, simulated]);

  useEffect(() => {
    // An account made at checkout only has a name guessed from the email: leave the name for the customer to type.
    if (user && form.name === "" && !hasAutoName(user)) setForm((f) => ({ ...f, name: user.name, phone: user.phone ?? f.phone }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const set = (k: keyof Addr) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // Check the pincode as soon as six digits are typed, and fill in the city and state.
  async function onPincode(e: React.ChangeEvent<HTMLInputElement>) {
    const pin = e.target.value.replace(/\D/g, "").slice(0, 6);
    setForm((f) => ({ ...f, pincode: pin }));
    if (pin.length < 6) return setPinState("idle");
    setPinState("checking");
    try {
      const res = await fetch(`/api/pincode/${pin}`);
      const r = await res.json();
      if (r.status === "valid") {
        setForm((f) => (f.pincode === pin ? { ...f, city: r.city || f.city, state: r.state || f.state } : f));
        setPinState("ok");
      } else setPinState(r.status === "invalid" ? "invalid" : "unknown");
    } catch {
      setPinState("unknown");
    }
  }

  async function post(url: string, body: unknown) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { res, body: await res.json().catch(() => ({})) };
  }

  function startPayment(session: PaymentSession) {
    return payWithRazorpay(session, {
      onSuccess: () => {
        cart.clear();
        router.push(`/order-success?id=${session.orderId}${guestQ(session.accessToken)}`);
      },
      onFailure: () => router.push(`/order-failed?id=${session.orderId}${guestQ(session.accessToken)}`),
      onDismiss: () => {
        setBusy(false);
        setMessage("Your payment wasn't completed. Your order is saved: press the button again to finish paying.");
      },
      onLoadError: () => {
        setBusy(false);
        setMessage("Could not load the payment window. Check your connection and try again.");
      },
      onAttemptFailed: () => setMessage(null),
    });
  }

  interface PaymentReply { paid?: boolean; simulated?: boolean; orderId: string; orderNumber: string; accessToken?: string | null; razorpayOrderId: string; amount: number; currency: string; keyId: string; prefill?: PaymentSession["prefill"] }

  async function continuePayment(b: PaymentReply, address: Addr) {
    if (b.paid) {
      cart.clear();
      router.push(`/order-success?id=${b.orderId}${guestQ(user ? null : b.accessToken)}`);
      return;
    }
    if (b.simulated) {
      setBusy(false);
      setTestPay({ orderId: b.orderId, token: user ? null : b.accessToken ?? null });
      return;
    }
    await startPayment({
      orderId: b.orderId,
      orderNumber: b.orderNumber,
      accessToken: user ? null : b.accessToken ?? null,
      razorpayOrderId: b.razorpayOrderId,
      amount: b.amount,
      currency: b.currency,
      keyId: b.keyId,
      prefill: { ...(b.prefill ?? { name: address.name, email: user?.email ?? email.trim() }), contact: toE164(b.prefill?.contact ?? address.phone) },
    });
  }

  async function placeOrder() {
    setMessage(null);
    const address = selected === "new" ? form : addresses.find((a) => a.id === selected)!;
    if (!address) return;
    setBusy(true);
    const sig = JSON.stringify([cart.items.map((i) => [i.variantId, i.quantity]), address, user?.id ?? normEmail, data?.couponCode ?? null, data?.total ?? null, giftBoxes, Array.from({ length: giftBoxes }, (_, i) => noteAt(i))]);

    // Same bag, address and total as an unpaid order we already created? Resume that order.
    if (pendingRef.current?.sig === sig) {
      const r = await post(`/api/orders/${pendingRef.current.orderId}/pay`, { accessToken: pendingRef.current.token ?? undefined });
      if (r.res.ok) return continuePayment(r.body, address);
      pendingRef.current = null;
    }

    const { res, body } = await post("/api/orders", {
      email: user ? undefined : email.trim() || undefined,
      items: cart.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      address,
      couponCode: data?.couponCode ?? null,
      expectedTotal: data?.total,
      giftBoxes,
      giftNotes: Array.from({ length: giftBoxes }, (_, i) => noteAt(i)),
    });

    if (!res.ok) {
      setBusy(false);
      setMessage(body.error ?? "Could not place your order");
      if (body.code === "PRICE_CHANGED") toast("Prices changed. Please review your new total.");
      return;
    }
    pendingRef.current = { sig, orderId: body.orderId, token: user ? null : body.accessToken ?? null };

    if (user && selected === "new" && saveAddress) {
      fetch("/api/account/addresses", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, isDefault: addresses.length === 0 }) }).catch(() => {});
    }
    await continuePayment(body, address);
  }

  async function finishTestPayment(success: boolean) {
    if (!testPay) return;
    setBusy(true);
    const v = await post("/api/orders/verify", success ? { orderId: testPay.orderId, accessToken: testPay.token ?? undefined } : { orderId: testPay.orderId, accessToken: testPay.token ?? undefined, failed: true });
    if (success && v.res.ok) {
      cart.clear();
      router.push(`/order-success?id=${testPay.orderId}${guestQ(testPay.token)}`);
    } else router.push(`/order-failed?id=${testPay.orderId}${guestQ(testPay.token)}`);
  }

  if (!cart.ready) return <div className="wrap min-h-[50vh] py-20" />;
  if (cart.items.length === 0) {
    return (
      <div className="wrap py-28 text-center">
        <h1 className="h-display text-4xl">Your bag is empty</h1>
        <Link href="/shop" className="btn btn-dark mt-8">Shop bags</Link>
      </div>
    );
  }

  const addrValid = selected !== "new" || (pinState !== "invalid" && pinState !== "checking" && form.name.length > 1 && /^[+\d][\d\s-]{8,16}$/.test(form.phone) && form.line1.length > 2 && form.city.length > 1 && form.state.length > 1 && /^\d{6}$/.test(form.pincode));
  const ready = emailOk && onlineAvailable && addrValid && Boolean(data) && !error;

  return (
    <div className="wrap py-10 lg:py-14">
      <h1 className="h-display mb-8 text-4xl">Checkout</h1>
      <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-8">
          {/* 1. Contact */}
          <section className="card p-6">
            <h2 className="mb-4 flex items-center gap-3 font-serif text-xl font-semibold"><span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-sm text-white">1</span> Contact</h2>
            {user ? (
              <p className="flex items-center gap-2 text-sm"><CheckCircle2 size={18} className="text-emerald-600" /> Signed in as <strong>{user.email}</strong></p>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="label" htmlFor="c-email">Email (optional)</label>
                  <div className="flex gap-2">
                    <input id="c-email" type="email" inputMode="email" autoComplete="email" className="input min-w-0 flex-1" placeholder="you@example.com" value={email} onChange={(e) => onEmailChange(e.target.value)} aria-describedby="c-email-help" />
                    <button type="button" className="btn btn-line shrink-0 !px-4" disabled={!emailLooksOk || otp.step === "sending" || otp.step === "checking" || otp.step === "signedin" || otp.cooldown > 0} onClick={sendCode}>
                      {otp.step === "sending" ? "Sending…" : otp.step === "sent" || otp.step === "checking" || otp.step === "signedin" ? (otp.cooldown > 0 ? `Resend in ${otp.cooldown}s` : "Resend code") : "Verify email"}
                    </button>
                  </div>
                  {otp.step === "signedin" ? (
                    <p id="c-email-help" role="status" className="mt-2 flex items-center gap-1.5 text-xs font-medium text-emerald-700"><CheckCircle2 size={15} /> Email verified. Signing you in…</p>
                  ) : otp.step === "sent" || otp.step === "checking" ? (
                    <div className="mt-3 space-y-2">
                      <label className="label" htmlFor="c-otp">Enter the 6-digit code we sent to {otp.forEmail}</label>
                      <div className="flex gap-2">
                        <input
                          id="c-otp"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          className="input min-w-0 flex-1 tracking-[0.5em]"
                          placeholder="······"
                          value={otp.code}
                          onChange={(e) => setOtp((o) => ({ ...o, code: e.target.value.replace(/\D/g, "").slice(0, 6), error: null }))}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); verifyCode(); } }}
                        />
                        <button type="button" className="btn btn-dark shrink-0 !px-5" disabled={otp.code.length !== 6 || otp.step === "checking"} onClick={verifyCode}>{otp.step === "checking" ? "Checking…" : "Verify"}</button>
                      </div>
                      <p id="c-email-help" className="text-xs text-muted">The code is valid for 10 minutes. Check your spam folder if you don&apos;t see it.</p>
                    </div>
                  ) : (
                    <p id="c-email-help" className="mt-2 text-xs text-muted">Add your email to get the order confirmation and updates. You can also tap Verify email and enter the code we send to create your account (no password needed), use coupons and track your order. Or just continue as a guest, even without an email.</p>
                  )}
                  {otp.error && <p role="alert" className="mt-2 text-xs font-medium text-berry">{otp.error}</p>}
                </div>
                <p className="text-sm text-muted">Already have an account? <Link href="/login?next=/checkout" className="font-semibold text-ink underline">Log in</Link> or <Link href="/signup?next=/checkout" className="font-semibold text-ink underline">create an account</Link>.</p>
              </div>
            )}
          </section>

          {/* 2. Address */}
          <section className="card p-6">
            <h2 className="mb-4 flex items-center gap-3 font-serif text-xl font-semibold"><span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-sm text-white">2</span> Delivery address</h2>
            <div className="space-y-3">
              {addresses.map((a) => (
                <label key={a.id} className={cn("flex cursor-pointer gap-3 rounded-sm border-[1.5px] p-4 text-sm", selected === a.id ? "border-ink bg-cream" : "border-[#e3d8c6]")}>
                  <input type="radio" name="addr" className="mt-1 accent-[#241f1a]" checked={selected === a.id} onChange={() => setSelected(a.id!)} />
                  <span><strong>{a.name}</strong> · {a.phone}<br />{a.line1}{a.line2 && `, ${a.line2}`}<br />{a.city}, {a.state} {a.pincode}</span>
                </label>
              ))}
              {addresses.length > 0 && (
                <label className={cn("flex cursor-pointer items-center gap-3 rounded-sm border-[1.5px] p-4 text-sm font-medium", selected === "new" ? "border-ink bg-cream" : "border-[#e3d8c6]")}>
                  <input type="radio" name="addr" className="accent-[#241f1a]" checked={selected === "new"} onChange={() => setSelected("new")} /> Use a new address
                </label>
              )}
            </div>
            {selected === "new" && (
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div><label className="label" htmlFor="a-name">Recipient name</label><input id="a-name" className="input" value={form.name} onChange={set("name")} autoComplete="name" /></div>
                <div><label className="label" htmlFor="a-phone">Phone</label><input id="a-phone" inputMode="tel" className="input" value={form.phone} onChange={set("phone")} autoComplete="tel" /></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="a-l1">Address</label><input id="a-l1" className="input" value={form.line1} onChange={set("line1")} placeholder="House no., building, street" autoComplete="address-line1" /></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="a-l2">Landmark / area (optional)</label><input id="a-l2" className="input" value={form.line2} onChange={set("line2")} autoComplete="address-line2" /></div>
                <div><label className="label" htmlFor="a-city">City</label><input id="a-city" className="input" value={form.city} onChange={set("city")} autoComplete="address-level2" /></div>
                <div><label className="label" htmlFor="a-state">State</label><input id="a-state" className="input" value={form.state} onChange={set("state")} autoComplete="address-level1" /></div>
                <div><label className="label" htmlFor="a-pin">Pincode</label><input id="a-pin" inputMode="numeric" maxLength={6} className="input" value={form.pincode} onChange={onPincode} autoComplete="postal-code" aria-invalid={pinState === "invalid"} />{pinState === "invalid" && <p className="mt-1.5 text-xs font-medium text-berry">We couldn't find this pincode. Please check it.</p>}{pinState === "checking" && <p className="mt-1.5 text-xs text-muted">Checking pincode…</p>}{pinState === "ok" && <p className="mt-1.5 text-xs text-emerald-700">Pincode verified</p>}</div>
                {user && <label className="flex items-center gap-2 self-end pb-3 text-sm"><input type="checkbox" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} className="accent-[#241f1a]" /> Save for next time</label>}
              </div>
            )}
          </section>

          {/* 3. Gift options */}
          {gift.enabled && (
            <section className="card p-6">
              <h2 className="mb-4 flex items-center gap-3 font-serif text-xl font-semibold"><span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-sm text-white">3</span> Gift options</h2>
              <label className={cn("flex cursor-pointer items-start gap-4 rounded-sm border-[1.5px] p-4", giftOn ? "border-ink bg-cream" : "border-[#e3d8c6]")}>
                <input type="checkbox" className="mt-1 h-4 w-4 accent-[#241f1a]" checked={giftOn} onChange={(e) => setGiftOn(e.target.checked)} />
                {gift.image && <span className="relative hidden h-20 w-20 shrink-0 overflow-hidden rounded-sm bg-white sm:block"><Image src={gift.image} alt="" fill sizes="80px" className="object-cover object-[50%_58%]" /></span>}
                <span className="text-sm">
                  <span className="flex items-center gap-2 font-semibold"><Gift size={17} /> Add a gift box {gift.fee > 0 ? `for ${formatINR(gift.fee)}${units > 1 ? " per box" : ""}` : "(free)"}</span>
                  <span className="text-muted">Your bag arrives in our signature gift box with tissue and ribbon, with a handwritten note card from you.</span>
                </span>
              </label>
              {giftOn && units > 1 && (
                <fieldset className="mt-4 space-y-3">
                  <legend className="label">You have {units} items. How should we pack them?</legend>
                  <label className={cn("flex cursor-pointer items-start gap-3 rounded-sm border-[1.5px] p-4 text-sm", !giftEach ? "border-ink bg-cream" : "border-[#e3d8c6]")}>
                    <input type="radio" name="gift-mode" className="mt-1 h-4 w-4 accent-[#241f1a]" checked={!giftEach} onChange={() => setGiftEach(false)} />
                    <span><span className="block font-semibold">All items in one gift box</span><span className="text-muted">1 box and 1 note card{gift.fee > 0 ? ` · ${formatINR(gift.fee)}` : ""}</span></span>
                  </label>
                  <label className={cn("flex cursor-pointer items-start gap-3 rounded-sm border-[1.5px] p-4 text-sm", giftEach ? "border-ink bg-cream" : "border-[#e3d8c6]")}>
                    <input type="radio" name="gift-mode" className="mt-1 h-4 w-4 accent-[#241f1a]" checked={giftEach} onChange={() => setGiftEach(true)} />
                    <span><span className="block font-semibold">Each item in its own gift box</span><span className="text-muted">{units} boxes and {units} note cards{gift.fee > 0 ? ` · ${units} × ${formatINR(gift.fee)} = ${formatINR(units * gift.fee)}` : ""}</span></span>
                  </label>
                </fieldset>
              )}
              {giftOn && (
                <div className="mt-4 space-y-4">
                  {boxLabels.map((label, i) => (
                    <div key={i}>
                      <label className="label" htmlFor={`gift-note-${i}`}>{giftBoxes > 1 ? `Note card ${i + 1} of ${giftBoxes}, for ${label}` : "Your message"} (optional, we'll write it on the card)</label>
                      <textarea id={`gift-note-${i}`} className="input min-h-24" maxLength={GIFT_NOTE_MAX} placeholder="Happy birthday! Wishing you the best year yet." value={noteAt(i)} onChange={(e) => setNoteAt(i, e.target.value)} />
                      <p className="mt-1 text-right text-xs text-muted">{noteAt(i).length}/{GIFT_NOTE_MAX}</p>
                    </div>
                  ))}
                  {giftBoxes > 1 && (
                    <button type="button" className="text-xs font-semibold underline underline-offset-4" onClick={() => setGiftNotes(Array.from({ length: giftBoxes }, () => noteAt(0)))}>Use the first message on every card</button>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 4. Payment */}
          <section className="card p-6">
            <h2 className="mb-4 flex items-center gap-3 font-serif text-xl font-semibold"><span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-sm text-white">{gift.enabled ? 4 : 3}</span> Payment</h2>
            <div className="space-y-3">
              {onlineAvailable ? (
                <div className="flex items-start gap-3 border-[1.5px] border-ink bg-cream p-4 text-sm">
                  <CreditCard size={18} className="mt-0.5 shrink-0" />
                  <span><span className="block font-semibold">Pay securely online</span><span className="text-muted">UPI, cards, net banking and wallets through Razorpay. We accept prepaid orders only.{simulated && " (Test mode: no real payment.)"}</span></span>
                </div>
              ) : null}
              {onlineAvailable && testMode ? (
                <p className="border border-dashed border-[#d6c8ad] bg-blush p-4 text-xs leading-relaxed text-muted">
                  <strong className="text-ink">Test mode.</strong> No real money is charged. Pay with card 4111 1111 1111 1111 (any future expiry, any CVV, and any OTP), or with the UPI ID success@razorpay.
                </p>
              ) : null}
              {onlineAvailable ? null : (
                <p className="border border-line bg-blush p-4 text-sm text-berry">Online payment isn't available right now. Please try again shortly.</p>
              )}
            </div>
          </section>
        </div>

        {/* Summary */}
        <aside className="card h-fit space-y-6 p-6 lg:sticky lg:top-28">
          <h2 className="font-serif text-xl font-semibold">Order summary</h2>
          <ul className="space-y-4">
            {cart.items.map((i) => (
              <li key={i.variantId} className="flex items-center gap-3 text-sm">
                <span className="relative h-16 w-14 shrink-0 overflow-hidden rounded-sm bg-cream">
                  {i.image && <Image src={i.image} alt="" fill sizes="56px" className="object-cover" />}
                  <span className="absolute -right-0 -top-0 grid h-5 min-w-5 place-items-center rounded-bl-lg bg-ink px-1 text-[0.65rem] font-bold text-white">{i.quantity}</span>
                </span>
                <span className="min-w-0 flex-1"><span className="line-clamp-1 font-medium">{nameWithColour(i.name, i.variantName)}</span><span className="text-xs text-muted">{i.variantName}</span></span>
                <span className="font-semibold">{formatINR(i.price * i.quantity)}</span>
              </li>
            ))}
          </ul>
          <CouponBox applied={data?.couponCode ?? null} error={data?.couponError ?? null} needsLogin={data?.couponNeedsLogin} onApply={setCoupon} onRemove={() => setCoupon(null)} />
          {data ? <PriceSummary p={data} /> : error ? null : <p className="text-sm text-muted">Calculating…</p>}
          {error && <p className="rounded-sm bg-blush p-3 text-sm font-medium text-berry">{error.message} <Link href="/cart" className="underline">Review your bag</Link></p>}
          {message && <p role="alert" className="rounded-sm bg-blush p-3 text-sm font-medium text-berry">{message}</p>}
          <button className="btn btn-dark btn-block !py-4" disabled={!ready || busy} onClick={placeOrder}>
            <Lock size={15} /> {busy ? "Please wait…" : `Pay ${data ? formatINR(data.total) : ""}`}
          </button>
          {!user && !emailOk && <p className="text-center text-xs text-muted">Enter a valid email address above, or clear the field to continue without one.</p>}
          <p className="text-center text-xs text-muted">By placing your order you agree to our <Link href="/terms" className="underline">terms</Link> and <Link href="/returns" className="underline">exchange policy</Link>.</p>
        </aside>
      </div>

      {testPay && (
        <div className="fixed inset-0 z-[400] grid place-items-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-sm bg-white p-7 text-center shadow-2xl">
            <p className="eyebrow">Test payment</p>
            <h3 className="font-serif mt-2 text-2xl font-semibold">Razorpay isn't connected yet</h3>
            <p className="mt-2 text-sm text-muted">This is a development-only stand-in for the payment window. Choose the outcome to test.</p>
            <button className="btn btn-dark btn-block mt-6" disabled={busy} onClick={() => finishTestPayment(true)}>Simulate successful payment</button>
            <button className="btn btn-line btn-block mt-3" disabled={busy} onClick={() => finishTestPayment(false)}>Simulate failed payment</button>
          </div>
        </div>
      )}
    </div>
  );
}
