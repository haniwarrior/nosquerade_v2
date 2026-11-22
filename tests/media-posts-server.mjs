// Test-only route: Vite otherwise transforms extensionless files as JavaScript.
import {createServer} from 'vite';
import {readFileSync} from 'node:fs';
const image=readFileSync(new URL('./assets/media-post.png',import.meta.url));
const server=await createServer({server:{host:'127.0.0.1',port:5196,strictPort:true},plugins:[{name:'media-post-fixture',configureServer(server){server.middlewares.use((req,res,next)=>{if(req.url?.split('?')[0]!=='/tests/assets/media-post-extensionless'){next();return;}res.setHeader('Content-Type','image/png');res.setHeader('Cache-Control','no-store');res.end(image);});}}]});
await server.listen();server.printUrls();
