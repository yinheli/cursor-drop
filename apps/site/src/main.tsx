import './styles/site.css';
import './styles/prompt.css';
import { mountSite } from './mount';
import { HomePage } from './pages/HomePage';

mountSite('home', <HomePage />);
