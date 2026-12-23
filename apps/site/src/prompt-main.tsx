import './styles/site.css';
import './styles/prompt.css';
import { mountSite } from './mount';
import { PromptPage } from './pages/PromptPage';

mountSite('prompt', <PromptPage />);
