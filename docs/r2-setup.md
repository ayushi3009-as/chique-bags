# Moving photos and videos from Cloudinary to Cloudflare R2

R2 is Cloudflare's file storage. For this shop it costs nothing at the current size (free: 10 GB stored, 1 million uploads and 10 million views a month) and, unlike Cloudinary, **sending the files to visitors is free**, so a traffic spike can no longer use up a quota.

How it works after the move:

- Every photo is stored in 4 ready-made sizes (400, 800, 1200 and 1800 pixels wide, WebP). A phone loads the small one, a big screen the large one. This replaces what Cloudinary did on the fly.
- Photos uploaded in the admin (and customers' return photos) are shrunk in the browser, then saved by our server into R2 in all 4 sizes.
- Reels are plain video files in R2.
- Old Cloudinary links keep working until the move is finished, so nothing breaks half way.

Total time: about 30 minutes. Your domain DNS stays at BigRock.

---

## Part 1. Create the Cloudflare account and the bucket

1. Go to <https://dash.cloudflare.com/sign-up> and sign up with the shop's email. Verify the email.
2. In the left menu click **Storage & databases → R2 object storage** (it may just say **R2**).
3. Cloudflare asks for a payment card to switch R2 on. You are **not charged** while you stay inside the free allowance above. Add the card and accept.
4. Click **Create bucket**.
   - **Bucket name:** `chique-bags` (lowercase, no spaces)
   - **Location:** Automatic is fine. If it offers a hint, choose **Asia-Pacific (APAC)**.
   - **Default storage class:** Standard
   - Click **Create bucket**.

## Part 2. Give the bucket a public address

The shop's pages need a public web address for the files. **Your domain's DNS stays at BigRock in every option below. Nothing about chiquebags.com changes.**

(Cloudflare only lets a bucket use your own address like media.chiquebags.com if that domain is managed by Cloudflare. That is why it is not offered here.)

### Option A (start with this): the free r2.dev address

Works in 2 minutes, no DNS change at all.

1. **R2 → chique-bags → Settings → Public Development URL → Enable**. Type `allow` to confirm.
2. Copy the address it shows, like `https://pub-1234567890abcdef.r2.dev` (no slash at the end).

Cloudflare describes this address as meant for testing: it has no caching and can be rate limited if traffic is very high. For a shop of this size it normally works fine, and the files are served by Cloudflare's network. If it ever becomes a problem, switch to Option B. Switching is one command and does not need any re-upload (see "Changing the public address later").

### Option B (later, if you want a rock-solid address): a second cheap domain just for photos

Buy a small extra domain (for example `chiquebags-media.com` or a `.xyz`, roughly ₹100 to ₹800 a year, BigRock sells them). Only THIS new domain is moved to Cloudflare. `chiquebags.com` stays at BigRock untouched.

1. In Cloudflare click **Add a domain**, enter the new domain, choose the **Free** plan.
2. Cloudflare shows two name servers. At BigRock, open the **new** domain → Name servers → Custom → enter those two. Wait for Cloudflare's "active" email.
3. **R2 → chique-bags → Settings → Custom Domains → Add** `media.<new domain>`. Wait for **Active**.
4. Your public address is `https://media.<new domain>`. Move the links over with the "Changing the public address later" step below.

## Part 3. Create the access keys

1. On the **R2 object storage** overview page, on the right, copy the **Account ID** (a long string of letters and numbers).
2. Click **Manage API tokens** (right side) → **Create API token**.
   - **Token name:** `chique-bags-website`
   - **Permissions:** **Object Read & Write**
   - **Specify bucket(s):** choose **Apply to specific buckets only** → `chique-bags`
   - Click **Create API Token**.
3. The next page shows **Access Key ID** and **Secret Access Key**. **Copy both now. The secret is shown only once.** (If you lose it, make a new token.)

You now have five values:

| Setting | Where it came from |
|---|---|
| `R2_ACCOUNT_ID` | Account ID, step 1 |
| `R2_ACCESS_KEY_ID` | Access Key ID, Part 3 |
| `R2_SECRET_ACCESS_KEY` | Secret Access Key, Part 3 |
| `R2_BUCKET` | `chique-bags` |
| `R2_PUBLIC_URL` | the r2.dev address from Part 2 (or your media domain later), no slash at the end |

**Do not paste the secret into any chat or message.** Put it only in the two places below.

## Part 4. Move the files

Do these in order.

### 4.1 Put the five values in your local `.env` file

Add these lines at the end of `D:\chique_bags\.env` (the file is private and never uploaded to GitHub):

```
R2_ACCOUNT_ID=...
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET=chique-bags
R2_PUBLIC_URL=https://pub-1234567890abcdef.r2.dev
```

### 4.2 Upload everything to R2 (changes nothing on the live site)

```powershell
npx tsx --env-file=.env scripts/migrate-to-r2.ts upload
```

It first saves a tiny test file and checks that it opens from the public address. If your public address is wrong or not active yet, it stops right there and says so. Then it finds every photo and video link in the database and the code, downloads each from Cloudinary, makes the 4 sizes, uploads them and checks each one opens. This takes about 10 to 20 minutes. Run it again if anything failed: it only does what is missing.

### 4.3 Add the five settings on Vercel

Vercel → the project for www.chiquebags.com → **Settings → Environment Variables**. Add the same five `R2_...` settings for **Production** (and Preview if you use it). The old `CLOUDINARY_...` and `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` settings are no longer used by the website and can be deleted after Part 5.

### 4.4 Deploy the new code

The new code knows how to show photos from R2 and uploads new photos there. Make sure the pending database change for gift boxes (`prisma/migrations/20261215120000_gift_box_count`) has been applied to the live database first, then commit, push and let Vercel deploy. Old Cloudinary links still work at this point.

### 4.5 Switch the links

First look at what would change (nothing is changed yet):

```powershell
npx tsx --env-file=.env scripts/migrate-to-r2.ts switch
```

Then make the change. The old values are saved in `scratch/r2-migration/db-before-....json` first, and it all happens in one go or not at all:

```powershell
npx tsx --env-file=.env scripts/migrate-to-r2.ts switch --apply
```

This updates the database (products, banners, categories, settings, order items). The website shows R2 photos from the next page load. It also rewrites `src/lib/reels.ts` and `prisma/seed-images.json`. **Commit and push those two files and let Vercel deploy again** so the home page reels use R2 too.

### 4.6 Check

- Open the home page, a product, the shop page, and the reels. Open one photo in a new tab: the address should start with your R2 address.
- In the admin, upload a new product photo. It should work and the address should start with your R2 address.
- Open the **Network** tab (F12) and confirm there are no requests to `res.cloudinary.com`.

### If something looks wrong: go back

```powershell
npx tsx --env-file=.env scripts/migrate-to-r2.ts restore scratch/r2-migration/db-before-<the file name>.json --apply
```

This puts the old Cloudinary links back in the database. For the two code files use `git revert` on that commit.

## Part 5. After a few weeks

Keep the Cloudinary account for about a month as a safety copy. A full backup of every file is also at `scratch/cloudinary-backup-2026-12-08` on this computer (and `scratch/migrate/out` holds the compressed versions). When you are happy, cancel or delete the Cloudinary accounts and remove the unused `CLOUDINARY_...` settings from Vercel.

## Changing the public address later

For example from the r2.dev address to a media domain (Option B). First make the new address work (Part 2) and update `R2_PUBLIC_URL` in `.env` and on Vercel, then:

```powershell
npx tsx --env-file=.env scripts/migrate-to-r2.ts rehost https://pub-1234567890abcdef.r2.dev https://media.your-new-domain.com
npx tsx --env-file=.env scripts/migrate-to-r2.ts rehost https://pub-1234567890abcdef.r2.dev https://media.your-new-domain.com --apply
```

(The first line only shows what would change, the second does it.) Commit and deploy the two code files it changes.

## Costs, for reference

At the current size (about 300 MB of photos, 3 videos) everything stays inside the free allowance, so **₹0 a month**. Beyond it, R2 charges about $0.015 per GB stored per month and nothing for views.
