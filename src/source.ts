export interface VideoItem {
  id: string;
  title: string;
  channel: string;
  channel_id?: string;
  duration?: number; // seconds
  views?: string;
  published?: string;
  url: string;
}

export interface Chapter { title: string; start: number }

export interface VideoDetail extends VideoItem {
  description: string;
  likes?: number;
  category?: string;
  tags?: string[];
  caption_languages: string[];
  chapters?: Chapter[];
  is_live?: boolean;
  related?: VideoItem[];
}

export interface TranscriptSegment { start: number; dur: number; text: string }

export interface TranscriptResult {
  id: string;
  language?: string;
  format: "text" | "segments";
  text?: string;
  segments?: TranscriptSegment[];
  truncated: boolean;
}

export interface CommentItem {
  author: string;
  text: string;
  likes?: number;
  published?: string;
  replies?: number;
}

export interface ChannelInfo {
  id: string;
  name: string;
  handle?: string;
  subscribers?: string;
  description?: string;
  url: string;
}

export interface Page<T> {
  count: number;
  items: T[];
  continuation?: string;
}

export interface StatusReport {
  library: string;
  session: "ok" | "error";
  signed_in: boolean;
  account?: string;
  accounts?: string[];
  active_account?: string;
  failed_step?: string;
  detail?: string;
}

export type SearchType = "video" | "channel" | "playlist" | "all";

export interface SearchOpts {
  type?: SearchType;
  limit: number;
  sort?: "relevance" | "rating" | "upload_date" | "view_count";
  upload_date?: "hour" | "today" | "week" | "month" | "year";
  duration?: "short" | "medium" | "long";
  continuation?: string;
}

/** Everything that touches the network. Tests swap in a fake. */
export interface Source {
  status(): Promise<StatusReport>;
  search(query: string, opts: SearchOpts): Promise<Page<VideoItem>>;
  videoInfo(id: string, includeRelated: boolean): Promise<VideoDetail>;
  transcript(id: string, lang: string | undefined, format: "text" | "segments", maxChars: number, maxSegments: number): Promise<TranscriptResult>;
  trending(limit: number): Promise<Page<VideoItem>>;
  channelInfo(ref: string): Promise<ChannelInfo>;
  channelVideos(ref: string, limit: number): Promise<Page<VideoItem>>;
  comments(video: string, limit: number, sort: "top" | "newest"): Promise<Page<CommentItem>>;
  homeFeed(limit: number, account?: string): Promise<Page<VideoItem>>;
  history(limit: number, account?: string): Promise<Page<VideoItem>>;
  subscriptionChannels(limit: number, account?: string): Promise<Page<ChannelInfo>>;
  subscriptionFeed(limit: number, account?: string): Promise<Page<VideoItem>>;
  playlists(limit: number, account?: string): Promise<Page<{ id: string; title: string; videos?: number; url: string }>>;
  playlistItems(id: string, limit: number, account?: string): Promise<Page<VideoItem>>;
  liked(limit: number, account?: string): Promise<Page<VideoItem>>;
  watchLater(limit: number, account?: string): Promise<Page<VideoItem>>;
  listAccounts(): { names: string[]; default: string };
  // Everything below changes the signed-in account.
  rate(video: string, rating: Rating, account?: string): Promise<WriteResult>;
  subscribe(channel: string, on: boolean, account?: string): Promise<WriteResult>;
  comment(video: string, text: string, account?: string): Promise<WriteResult>;
  removeFromHistory(video: string, account?: string): Promise<WriteResult>;
  // seconds omitted means the whole video.
  watch(video: string, seconds: number | undefined, account?: string): Promise<WriteResult>;
  notInterested(video: string, scope: "video" | "channel", account?: string): Promise<WriteResult>;
}

export type Rating = "like" | "dislike" | "none";

export interface WriteResult {
  action: string;
  target: string;
  account: string;
  detail?: string;
}

export class NotSignedIn extends Error {
  constructor() { super("no YouTube session for this account; log into YouTube in the Firefox profile, or set its cookies_db in accounts.json"); }
}
