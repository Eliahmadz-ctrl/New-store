import json, urllib.request, urllib.parse, urllib.error, base64, hashlib, concurrent.futures, pathlib, time
root=pathlib.Path('catalogue-export'); root.mkdir(exist_ok=True); (root/'images').mkdir(exist_ok=True)
def get(url):
 req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0 CataloguePrint/1.0','Accept':'*/*'})
 with urllib.request.urlopen(req,timeout=35) as r: return r.read()
catalog=json.loads(get('https://eliahco.vercel.app/api/load-data?view=public'))
urls=set()
for p in catalog.get('products',[])+catalog.get('iphones',[]):
 if p.get('image'): urls.add(p['image'])
 for a in p.get('gallery',[]) or []:
  if a.get('type')=='image' and a.get('url'): urls.add(a['url'])
 for a in p.get('variants',[]) or []:
  if a.get('image'): urls.add(a['image'])
print('Products:',len(catalog.get('products',[])),'phones:',len(catalog.get('iphones',[])),'unique pictures:',len(urls),flush=True)
def work(u):
 name=hashlib.sha256(u.encode()).hexdigest()
 try:
  if u.startswith('data:image/'):
   data=base64.b64decode(u.split(',',1)[1],validate=True)
  else:
   url=urllib.parse.urljoin('https://eliahco.vercel.app/',u)
   if urllib.parse.urlparse(url).scheme not in ('http','https'): return u,None,'unsupported scheme'
   for attempt in range(3):
    try: data=get(url); break
    except Exception:
     if attempt==2: raise
     time.sleep(1+attempt)
  if len(data)>12_000_000: raise ValueError('image too large')
  (root/'images'/name).write_bytes(data)
  return u,name,None
 except Exception as e: return u,None,str(e)[:120]
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool: results=list(pool.map(work,urls))
images={url:name for url,name,err in results if name}
errors=[{'url':url[:300] if not url.startswith('data:') else 'embedded image', 'error':err} for url,name,err in results if err]
for p in catalog.get('products',[])+catalog.get('iphones',[]):
 p['_cover_file']=images.get(p.get('image'))
 p.pop('image',None)
 for a in p.get('gallery',[]) or []:
  a['_file']=images.get(a.get('url')); a.pop('url',None)
 for a in p.get('variants',[]) or []:
  a['_file']=images.get(a.get('image')); a.pop('image',None)
(root/'catalogue.json').write_text(json.dumps({'products':catalog.get('products',[]),'iphones':catalog.get('iphones',[]),'settings':catalog.get('settings',{}),'deliveryLocations':catalog.get('deliveryLocations',[]),'image_errors':errors},ensure_ascii=False))
print('Downloaded:',len(images),'failed:',len(errors));print(json.dumps(errors,ensure_ascii=False)[:5000])
