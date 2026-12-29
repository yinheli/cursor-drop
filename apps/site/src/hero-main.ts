import './hero-film/style.css';
import './hero-film/film.css';
import './hero-film/phone-ui.css';
import './hero-film/mac-stage.css';
import { clock } from './hero-film/timeline';
import { mountHero } from './hero-film/mount';
import type { PhoneColor } from './hero-film/phone3d';

const query = new URLSearchParams(window.location.search);
const lang = query.get('lang') === 'en' ? 'en' : 'zh';
const color: PhoneColor = query.get('color') === 'glacier' ? 'glacier' : 'burgundy';
mountHero(document.getElementById('root')!, color, lang);
(window as unknown as { __clock: typeof clock }).__clock = clock;
