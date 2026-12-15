import { fail, limit } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { handlePhotoUpload } from "@/lib/upload-handler";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// A photo uploaded by a customer for a return request. Login required, rate limited. Return photos only need to show damage, so they are kept smaller.
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return fail("Please log in.", 401);
  const limited = await limit(req, "photo-upload", 30, 60 * 60_000, user.id);
  if (limited) return limited;
  return handlePhotoUpload(req, "chique-bags/returns", 70);
}
