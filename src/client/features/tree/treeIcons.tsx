import mainChat from '../../../../media/icon-main-chat.svg';
import chatBubble from '../../../../media/icon-chat.svg';
import epic from '../../../../media/icon-epic.svg';
import ticket from '../../../../media/icon-ticket.svg';

// The file's shape, filled with the text colour, so it follows the theme. The build puts the
// SVG in as plain text, quotes and all; a raw " would end the CSS url("…") early.
export const maskOf = (url: string) => {
  const css = `url("${url.replace(/"/g, '%22')}")`;
  return { maskImage: css, WebkitMaskImage: css };
};

// A project's main chat: the Elaia tree from media/icon-main-chat.svg, in the text colour.
export const MainChat = () => (
  <span
    className="mask-icon tree-logo"
    style={maskOf(mainChat)}
    role="img"
    aria-label="main chat"
  />
);

// A chat from the + button: the speech bubble from media/icon-chat.svg, in the text colour.
export const PlainChat = () => (
  <span className="mask-icon sprig" style={maskOf(chatBubble)} role="img" aria-label="chat" />
);

// A project's Settings page.
export const SettingsIcon = () => (
  <span className="tree-icon-text" aria-hidden="true">
    ⚙
  </span>
);

// An epic: the olive branch from media/icon-epic.svg, painted in the text colour.
export function EpicIcon() {
  return <span className="mask-icon bough" style={maskOf(epic)} role="img" aria-label="epic" />;
}

// An idle ticket: the olive sprig (κλαδί) from media/icon-ticket.svg, in the text colour.
export function TicketIcon() {
  return <span className="mask-icon sprig" style={maskOf(ticket)} role="img" aria-label="idle" />;
}
