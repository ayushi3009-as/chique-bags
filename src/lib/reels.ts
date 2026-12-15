export interface Reel {
  id: string;
  /** The video file (already compressed small and silent before it was uploaded, so it is served as it is). */
  video: string;
  /** A still frame shown until the video plays. */
  poster: string;
  /** The reel on Instagram: opened when the video is clicked. */
  url: string;
  label: string;
}


/** The reels shown at the bottom of the homepage. To change them, edit this list. */
export const REELS: Reel[] = [
  {
    id: "reel001",
    video: "https://pub-a530392702f54ee990f0d1ac4ef557c7.r2.dev/media/chique-bags/reels/reel001.mp4",
    poster: "https://pub-a530392702f54ee990f0d1ac4ef557c7.r2.dev/media/chique-bags/reels/reel001-poster.jpg",
    url: "https://www.instagram.com/reel/DdEtroqhCGx/",
    label: "Chique Bags reel 1",
  },
  {
    id: "reel002",
    video: "https://pub-a530392702f54ee990f0d1ac4ef557c7.r2.dev/media/chique-bags/reels/reel002.mp4",
    poster: "https://pub-a530392702f54ee990f0d1ac4ef557c7.r2.dev/media/chique-bags/reels/reel002-poster.jpg",
    url: "https://www.instagram.com/reel/DfP2pmgB0tD/",
    label: "Chique Bags reel 2",
  },
  {
    id: "reel003",
    video: "https://pub-a530392702f54ee990f0d1ac4ef557c7.r2.dev/media/chique-bags/reels/reel003.mp4",
    poster: "https://pub-a530392702f54ee990f0d1ac4ef557c7.r2.dev/media/chique-bags/reels/reel003-poster.jpg",
    url: "https://www.instagram.com/reel/DfPQCV3Pqvk/",
    label: "Chique Bags reel 3",
  },
];
