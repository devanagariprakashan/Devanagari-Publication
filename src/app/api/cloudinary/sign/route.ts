import { v2 as cloudinary } from "cloudinary";
import { checkParamsToSign } from "@/lib/cloudinary-sign";
import { isAdmin } from "@/lib/require-admin";

const refuse = (error: string, status: number) => Response.json({ error }, { status });

// Signs uploads from the admin panel. Only a signed-in admin gets a signature.
export async function POST(request: Request) {
  try {
    if (!(await isAdmin())) return refuse("Please sign in as an admin.", 401);

    const body: unknown = await request.json().catch(() => null);
    const checked = checkParamsToSign(
      (body as { paramsToSign?: unknown } | null)?.paramsToSign,
      process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET,
    );
    if ("refused" in checked) {
      // Names only, so an upload option that needs allowing is easy to spot.
      console.warn("Cloudinary signing refused. Parameters:", checked.refused.join(", ") || "(missing)");
      return refuse("These upload settings are not allowed.", 400);
    }

    const secret = process.env.CLOUDINARY_API_SECRET;
    if (!secret) return refuse("Uploads are not configured.", 500);
    return Response.json({ signature: cloudinary.utils.api_sign_request(checked.params, secret) });
  } catch (error) {
    console.error("Cloudinary signing failed", error);
    return refuse("Could not sign the upload.", 500);
  }
}
