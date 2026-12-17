/**
 * The board page. Each file is one part of the page; this one wires them up in page order.
 * ES modules, no build step: the board server serves them from ui/js/.
 */
import { setup as messages } from './messages.js';
import { setup as board } from './board.js';
import { setup as detail } from './detail.js';
import { setup as events } from './events.js';
import { setup as sideEvents } from './side-events.js';
import { setup as boardEvents } from './board-events.js';
import { setup as palette } from './palette.js';
import { setup as notify } from './notify.js';
import { setup as chatWindow } from './chat-window.js';
import { setup as chatPoll } from './chat-poll.js';
import { setup as chatRender } from './chat-render.js';
import { setup as pets } from './pets.js';
import { setup as live } from './live.js';

messages();
board();
detail();
events();
sideEvents();
boardEvents();
palette();
notify();
chatWindow();
chatPoll();
chatRender();
pets();
live();
