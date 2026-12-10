import type { App } from "@slack/bolt";

export type SlackClient = App["client"];

/**
 * Uploads an image and returns its file ID.
 *
 * Without `share`, the file stays private (not posted anywhere), for use in an image block
 * as `slack_file: { id }`. The same bot token must upload and post, or Slack won't let the
 * message show the file.
 *
 * With `share`, Slack posts the file as its own message in that channel. That's the only
 * way to get an animated GIF to play.
 */
export async function uploadImage(
  client: SlackClient,
  data: Buffer,
  filename: string,
  altText: string,
  share?: { channel: string; title: string },
): Promise<string> {
  const args = share
    ? { file: data, filename, alt_text: altText, channel_id: share.channel, title: share.title }
    : { file: data, filename, alt_text: altText };
  // uploadV2 is typed loosely; it resolves to one files.completeUploadExternal response per upload.
  const res = (await client.files.uploadV2(args)) as {
    files?: Array<{ files?: Array<{ id?: string }> }>;
  };
  const id = res.files?.[0]?.files?.[0]?.id;
  if (!id) throw new Error("Slack accepted the upload but returned no file ID");
  return id;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Slack rejects blocks that reference a file it's still processing (`invalid_blocks`,
 * "invalid slack file"). In testing that took about 1.5s after upload. Retry with backoff
 * for up to about 8s before giving up.
 */
export async function withFileRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [500, 1000, 1500, 2000, 3000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const code = (err as { data?: { error?: string } }).data?.error;
      const delay = delays[attempt];
      if (code !== "invalid_blocks" || delay === undefined) throw err;
      await sleep(delay);
    }
  }
}
