// The privacy policy, shown in Settings › Privacy policy. The website has the same text
// (website/privacy.html): change both together, and the date.

export const PRIVACY_UPDATED = '2 January 2027';
export const PRIVACY_URL = 'https://melo-moment.pages.dev/privacy';
export const CONTACT_EMAIL = 'melomomenthq@gmail.com';

export interface PrivacySection {
  title: string;
  paragraphs: string[];
}

export const PRIVACY: PrivacySection[] = [
  {
    title: 'In short',
    paragraphs: [
      'Melo Moment keeps your photos, songs and voice notes on your phone. There is no Melo Moment account, no server, no ads, no analytics and no tracking. The developer never receives your memories or any information about you.',
    ],
  },
  {
    title: 'What stays on your phone',
    paragraphs: [
      'Your memories are saved as photos in Pictures › Melo Moment on your phone, with their song, voice note, title, story, cover, extra photos and short videos inside the file.',
      'The picture your gallery shows has a small Melo Moment sun on it, so you can tell a memory from the original photo. It is added on your phone, your original photo isn’t changed, and you can turn it off in Settings › Appearance.',
      'When you add a video, only the part you choose (up to 15 seconds) goes into the memory. It is cut and made smaller on your phone, your original video isn’t changed, and its sound is saved only if you use it.',
      'When you import memories, the app saves a copy of each one you choose in Pictures › Melo Moment. The files you import from stay as they were, and nothing is uploaded.',
      'Settings, favourites, collection details and saved voice recordings are kept in the app’s private storage, which other apps can’t read.',
      'Locked memories are encrypted on your phone. Their keys are protected by your PIN, pattern or password and by your phone’s secure hardware (Android Keystore). Nobody, including the developer, can open them without your PIN or recovery code.',
    ],
  },
  {
    title: 'Permissions the app uses',
    paragraphs: [
      'Photos: only the photos and videos you pick, to make a memory or its cover. If you bring back memories from before reinstalling, or restore a backup, Android asks for photo access so the app can look for them in Pictures › Melo Moment.',
      'All files: only if you allow it in Settings › Import memories, so the app can find memories and backups saved on your phone, for example in Downloads or WhatsApp. It searches only while you use that page. It checks a few bytes of photos and Melo Moment files to recognise its own, opens only those, and never changes or uploads the files it finds. You can turn this off at any time in Android’s settings, and pick files yourself instead.',
      'Microphone: only while you record a voice note.',
      'Audio files: to list the songs and recordings on your phone so you can pick one. Nothing is uploaded.',
      'Fingerprint or face: only if you turn on fingerprint unlock. Android checks it; the app never sees your fingerprint, only whether the check passed.',
      'Internet: only for Google Drive backup, if you turn it on, for searching and downloading Free music when you use it, for finding or suggesting a place’s name when you add a location, and for checking for and downloading new versions of the app.',
      'Install apps: only if you tap Update or Go back. Android asks you once to allow Melo Moment to install apps, then shows its own installer each time. The app installs only its own versions, and you can turn this off at any time in Android’s settings.',
      'Vibration: for the small vibration on taps, which you can turn off in Settings › Sound and vibration.',
      'Location: only when you tap “Use my location” while adding a place to a memory, to find the place’s name. Never in the background.',
    ],
  },
  {
    title: 'Google Drive backup (optional)',
    paragraphs: [
      'If you connect Google Drive, you sign in with Google and allow access to the Google Drive files Melo Moment creates (the “drive.file” permission). Melo Moment can’t see any other files in your Drive.',
      'Backups go straight from your phone to your own Google Drive, into a Melo Moment folder. They never pass through any server of the developer. Locked memories are uploaded still encrypted.',
      'Melo Moment uses your Google account only to save and restore these backups. It doesn’t read your name, contacts or anything else from your account, and doesn’t share any of it.',
      'You can disconnect at any time in Settings › Backup, which also removes the app’s access. Files already in your Drive stay there until you delete them. Your Drive is covered by Google’s privacy policy.',
      'Melo Moment’s use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.',
    ],
  },
  {
    title: 'Free music (optional)',
    paragraphs: [
      'When you search Free music, the words you type are sent to Openverse (run by WordPress) to find openly licensed songs and sounds. Previews and the songs you use are downloaded from where they’re kept: Jamendo, Freesound or Wikimedia Commons. Like any website, these services can see your phone’s internet address when it connects.',
      'Nothing else is sent: not your memories, photos, recordings or any information about you. A song you use is saved inside your memory on your phone, with its artist, licence and a link to its page.',
      'Openverse is covered by the WordPress.org privacy policy; Jamendo, Freesound and Wikimedia Commons by their own.',
    ],
  },
  {
    title: 'Location (optional)',
    paragraphs: [
      'If you tap “Use my location”, the phone finds where you are and asks Android’s address lookup (on most phones run by Google) for the name of that place. Melo Moment keeps only the name you choose, such as “Baga Beach, Goa”. Your position is never saved in the memory, never kept by the app and never sent to the developer.',
      'You can also type a place. While you type, the words in the place box (and nothing else) are sent to Android’s address lookup (on most phones run by Google) and to Photon, an OpenStreetMap search run by komoot, to suggest matching places. Like any website, these services can see your phone’s internet address. Typing a place never uses your location. The place name is saved inside the memory, so it goes along when you share it. You can change or remove it any time by editing the memory.',
    ],
  },
  {
    title: 'App updates',
    paragraphs: [
      'While you use the app, at most every 6 hours, it reads a small file on the Melo Moment website to see whether there is a newer version. If you tap Update or Go back, that version is downloaded from the project’s GitHub releases page and checked before Android installs it.',
      'Nothing about you, your phone or your memories is sent. Like any website, Cloudflare (which hosts the Melo Moment website) and GitHub can see your phone’s internet address when it connects. You can turn this check off in Settings › Updates.',
    ],
  },
  {
    title: 'Sharing',
    paragraphs: [
      'When you share a memory, the app hands the file to the app you choose (Drive, Gmail, WhatsApp…). The file contains the photo, its sound, its title and story, and its place name, if you added one. What happens next is up to that app and the people you send it to.',
    ],
  },
  {
    title: 'Deleting your data',
    paragraphs: [
      'Delete a memory in the app, or delete its photo in your gallery or file manager. Uninstalling the app deletes its private storage, including locked memories and saved recordings; your normal memories stay in Pictures › Melo Moment. Make a backup first if you want to keep locked memories.',
    ],
  },
  {
    title: 'Children',
    paragraphs: ['Melo Moment is not made for children under 13 and doesn’t knowingly collect information from anyone.'],
  },
  {
    title: 'Changes and questions',
    paragraphs: [
      'If this policy changes, the new version is published here and on the Melo Moment website with a new date.',
      `Questions? Email ${CONTACT_EMAIL}, or open an issue on the Melo Moment GitHub page: github.com/Siddharth692k/Melo-Moment.`,
    ],
  },
];
