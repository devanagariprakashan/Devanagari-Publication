// Browser side of a signed upload straight to Cloudinary. /api/cloudinary/sign only signs for a signed-in admin.

export async function uploadToCloudinary(file: Blob, filename: string): Promise<string> {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.NEXT_PUBLIC_CLOUDINARY_API_KEY;
  if (!cloudName || !apiKey) throw new Error("Uploads are not configured.");

  const preset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
  const params: Record<string, string> = { timestamp: String(Math.floor(Date.now() / 1000)) };
  if (preset) params.upload_preset = preset;

  const signed = await fetch("/api/cloudinary/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ paramsToSign: params }),
  });
  const signedBody = await signed.json().catch(() => null);
  if (!signed.ok || !signedBody?.signature) throw new Error(signedBody?.error || "Could not sign the upload.");

  const form = new FormData();
  form.append("file", file, filename);
  form.append("api_key", apiKey);
  form.append("signature", signedBody.signature);
  for (const [key, value] of Object.entries(params)) form.append(key, value);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, {
    method: "POST",
    body: form,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.secure_url) throw new Error(body?.error?.message || "Cloudinary rejected the upload.");
  return String(body.secure_url);
}
