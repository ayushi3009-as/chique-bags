import { adminGuard } from "@/lib/api";
import { handlePhotoUpload } from "@/lib/upload-handler";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// A photo uploaded from the admin: product, banner, category and settings photos.
export async function POST(req: Request) {
  const denied = await adminGuard();
  if (denied) return denied;
  return handlePhotoUpload(req, "chique-bags/products", 80, true);
}
