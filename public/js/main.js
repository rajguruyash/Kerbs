import { $ } from './dom.js';
import { mountHeader, mountFooter } from './layout.js';
import { route, render } from './router.js';
import { mount as mountChat } from './chat.js';
import { homePage } from './pages/home.js';
import { shopPage } from './pages/shop.js';
import { productPage } from './pages/product.js';
import { bagPage, thanksPage } from './pages/bag.js';
import { ordersPage } from './pages/orders.js';
import { helpPage } from './pages/help.js';
import { loginPage } from './pages/login.js';
import { auth } from './auth.js';

route(/^\/$/, () => homePage());
route(/^\/shop$/, shopPage);
route(/^\/p\/(?<id>[\w-]+)$/, productPage);
route(/^\/bag$/, bagPage, 'Your bag · Kerb');
route(/^\/thanks$/, thanksPage);
route(/^\/orders$/, ordersPage);
route(/^\/login$/, loginPage);
route(/^\/help(?:\/(?<rest>[\w%.-]+))?$/, helpPage);

auth.ready();
mountHeader($('#top'));
mountFooter($('#foot'));
mountChat();
addEventListener('hashchange', render);
render();
