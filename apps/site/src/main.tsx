import './styles/site.css';
import { mountSite } from './mount';
import { HomePage } from './pages/HomePage';

mountSite('home', <HomePage />);
