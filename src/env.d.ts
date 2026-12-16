/** The version in package.json, set by Vite at build time. */
declare const __APP_VERSION__: string

/** Present only in the desktop app, where scripts are files in a folder the writer chose. */
interface Window {
  sceneMarginDesktop?: {
    mode: 'offline' | 'server';
    /** Where the scripts are saved. */
    folder: string;
    /** Saves the mode and restarts the app in it. */
    setMode: (mode: 'offline' | 'server') => Promise<void>;
    showFolder: () => Promise<void>;
    /** Asks for a folder. True when the app is restarting with it. */
    changeFolder: () => Promise<boolean>;
    readDrafts: () => Promise<unknown[]>;
    writeDraft: (id: string, expected: string | null, draft?: unknown) => Promise<void>;
    /** Words chosen from "Add to dictionary" in the right-click menu. Returns a function that stops listening. */
    onAddWord: (callback: (word: string) => void) => () => void;
    /** Asks where to save, then saves the page as printed. False when the person cancels. */
    savePdf: (name: string) => Promise<boolean>;
  };
}
