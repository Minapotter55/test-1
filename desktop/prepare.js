// Copies the shared web app into desktop/app so it runs offline.
require('../tools/bundle-web.js')(require('path').join(__dirname, 'app'));
