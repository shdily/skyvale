import {createServer} from 'vite';
import {fileURLToPath} from 'node:url';

// A module-only loader for CPU gameplay tests. Keep Vite inside src so
// past review builds beside it are not scanned as fresh HTML entries.
export function createWorldServer(){
  const root=fileURLToPath(new URL('../../src/',import.meta.url));
  return createServer({configFile:false,root,resolve:{alias:{'@':root}},
    server:{middlewareMode:true,hmr:false,watch:null,ws:false},
    publicDir:false,appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
}
