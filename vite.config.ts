import { execSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';

function buildId(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev';
  } catch {
    return 'dev';
  }
}

/** Pages caches index.html. The worker fetches HTML from the network and takes over immediately. */
function versionPlugin(build: string): Plugin {
  const sw = `const BUILD=${JSON.stringify(build)};
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',(event)=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter((key)=>key!=='mb-'+BUILD).map((key)=>caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',(event)=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin)return;
  const fresh=req.mode==='navigate'||url.pathname.endsWith('.html')||url.pathname.endsWith('/version.json')||url.pathname.endsWith('/sw.js')||url.pathname.endsWith('/');
  if(fresh){
    event.respondWith(fetch(req,{cache:'no-store'}));
    return;
  }
  event.respondWith((async()=>{
    const cache=await caches.open('mb-'+BUILD);
    try{
      const res=await fetch(req);
      if(res.ok)cache.put(req,res.clone());
      return res;
    }catch(err){
      const hit=await cache.match(req);
      if(hit)return hit;
      throw err;
    }
  })());
});
`;
  return {
    name: 'mb-build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build }) });
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw });
    },
  };
}

export default defineConfig(() => {
  const build = buildId();
  return {
    base: process.env.VITE_BASE || '/',
    define: {
      __MB_BUILD__: JSON.stringify(build),
    },
    plugins: [versionPlugin(build)],
    build: {
      target: 'es2022',
      sourcemap: false,
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
    },
  };
});
