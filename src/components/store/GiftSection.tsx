import Image from "next/image";
import Link from "next/link";
import { giftBoxPhoto } from "@/lib/gift";
import { formatINR } from "@/lib/utils";

const STEPS = [
  ["01", "Choose any bag", "Every bag in the shop can be gifted."],
  ["02", "Add a gift box", "Tick the gift box at checkout. With more than one bag, put them all in one box or each in its own."],
  ["03", "Write your note", "Your message goes on a card tucked inside each box."],
];

export default function GiftSection({ image: custom, fee, full = false }: { image: string; fee: number; full?: boolean }) {
  const image = giftBoxPhoto(custom);
  return (
    <section className="bg-blush">
      {/* Kept inside the normal page width, so the photo has a margin on the left instead of running to the screen edge. */}
      <div className="wrap grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-2 lg:gap-16 lg:py-20">
        <div className="relative h-[340px] sm:h-[440px] lg:h-[540px]">
          <Image src={image} alt="A pink Chique Bags gift box tied with a satin ribbon" fill sizes="(min-width:1360px) 620px, (min-width:1024px) 45vw, 100vw" className="object-cover object-[50%_58%]" priority={full} />
        </div>
        <div className="flex flex-col justify-center lg:pr-6">
          <p className="eyebrow">Gifting</p>
          <h2 className="h-display mt-4 text-4xl sm:text-5xl lg:text-[3.4rem]">Make it a gift, <em>in one tap</em></h2>
          <p className="mt-6 max-w-md leading-relaxed text-muted">
            Add our signature gift box and a handwritten note to <span className="text-ink">any purchase</span> {fee > 0 ? <>at {formatINR(fee)} per box</> : "for free"}. We pack it beautifully, you just tell us what to write.
          </p>
          <ol className="mt-9 divide-y divide-rose-soft/50 border-y border-rose-soft/50">
            {STEPS.map(([n, t, d]) => (
              <li key={n} className="flex gap-5 py-4">
                <span className="font-serif text-2xl text-gold">{n}</span>
                <span>
                  <span className="block text-[0.95rem] font-medium">{t}</span>
                  <span className="text-[0.88rem] text-muted">{d}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link prefetch={false} href="/shop" className="btn btn-dark">Choose a gift</Link>
            {!full && <Link prefetch={false} href="/gifting" className="btn btn-line">How it works</Link>}
          </div>
        </div>
      </div>
    </section>
  );
}
