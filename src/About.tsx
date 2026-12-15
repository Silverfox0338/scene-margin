import { Dialog } from './dialogs'

const base = import.meta.env.BASE_URL

/** Copyright, the credit the license asks for, and links to the license files each build ships. */
export function AboutDialog({ onClose }: { onClose: () => void }) {
  return <Dialog title="About Scene Margin" onClose={onClose}>
    <div className="about">
      <p><strong>Scene Margin {__APP_VERSION__}</strong> by Silverfox0338</p>
      <p>Copyright © 2026 Silverfox0338.</p>
      <p>Scene Margin is source-available under the Scene Margin License. It is not open source. Scene Margin claims no rights in the scripts you write.</p>
      <ul aria-label="Licenses">
        <li><a className="subtle-link" href={`${base}LICENSE.txt`} target="_blank" rel="noreferrer">Scene Margin License</a></li>
        <li><a className="subtle-link" href={`${base}LICENSE-PLUGIN-API.txt`} target="_blank" rel="noreferrer">Plugin API license (MIT)</a></li>
        <li><a className="subtle-link" href={`${base}THIRD_PARTY_NOTICES.txt`} target="_blank" rel="noreferrer">Third-party notices</a></li>
      </ul>
    </div>
    <div className="dialog-actions"><button className="button primary" onClick={onClose}>Close</button></div>
  </Dialog>
}
