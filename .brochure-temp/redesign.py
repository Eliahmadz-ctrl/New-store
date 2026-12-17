import json,pathlib,io,math
from PIL import Image,ImageOps
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader,simpleSplit
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
P=pathlib.Path('catalogue-export');d=json.loads((P/'catalogue.json').read_text()); products=d['products']+d['iphones']; out=pathlib.Path('deliverables/Eliah-Co-Product-Catalogue-Large-Photos.pdf');out.parent.mkdir(exist_ok=True)
for n,f in [('S','DejaVuSans.ttf'),('SB','DejaVuSans-Bold.ttf'),('R','DejaVuSerif.ttf'),('RB','DejaVuSerif-Bold.ttf')]: pdfmetrics.registerFont(TTFont(n,'/usr/share/fonts/truetype/dejavu/'+f))
W,H=A4; M=37; RIGHT=W-M; DARK=colors.HexColor('#20201f'); GOLD=colors.HexColor('#a37c4a'); BEIGE=colors.HexColor('#eee7dc'); SAND=colors.HexColor('#f8f6f2'); WHITE=colors.white; MUTED=colors.HexColor('#726b63'); BORDER=colors.HexColor('#e4dcd0')
c=canvas.Canvas(str(out),pagesize=A4,pageCompression=1);c.setTitle('Eliah & Co. Large Photo Catalogue');c.setAuthor('Eliah & Co.');page=0;missing=[];photos=0

def rect(x,y,w,h,col,r=0,stroke=None):
 c.setFillColor(col); c.setStrokeColor(stroke or col);c.roundRect(x,y,w,h,r,fill=1,stroke=int(stroke is not None))
def text(x,y,s,font='S',size=9,col=DARK):
 c.setFillColor(col);c.setFont(font,size);c.drawString(x,y,str(s))
def right(x,y,s,font='S',size=9,col=DARK):
 c.setFillColor(col);c.setFont(font,size);c.drawRightString(x,y,str(s))
def wrap(x,y,s,width,font='S',size=9,leading=14,col=DARK,max_lines=None):
 ls=simpleSplit(str(s),font,size,width)
 if max_lines and len(ls)>max_lines: ls=ls[:max_lines-1]+[ls[max_lines-1].rstrip(' .,')+'…']
 for i,line in enumerate(ls): text(x,y-i*leading,line,font,size,col)
 return y-len(ls)*leading

def fit(name,x,y,w,h,back=SAND):
 global photos
 rect(x,y,w,h,back,0)
 if not name: return False
 try:
  im=Image.open(P/'images'/name);im=ImageOps.exif_transpose(im).convert('RGB'); im.thumbnail((1500,1500),Image.Resampling.LANCZOS)
  b=io.BytesIO();im.save(b,format='JPEG',quality=88,optimize=True);b.seek(0)
  ir=ImageReader(b);iw,ih=im.size;k=min(w/iw,h/ih);c.drawImage(ir,x+(w-iw*k)/2,y+(h-ih*k)/2,iw*k,ih*k,mask='auto');photos+=1;return True
 except Exception as e:missing.append(str(name));return False

def footer():
 c.setStrokeColor(BORDER);c.line(M,32,RIGHT,32); text(M,19,'ELIAH & CO.   /   KITWE, ZAMBIA',size=7,col=MUTED);right(RIGHT,19,f'{page:02}',font='SB',size=8,col=GOLD)
def begin(label=''):
 global page
 page+=1
 if label:
  text(M,H-38,'ELIAH & CO.',font='RB',size=12);right(RIGHT,H-36,label.upper(),font='SB',size=7,col=GOLD)
  c.setStrokeColor(BORDER);c.line(M,H-49,RIGHT,H-49)
def end():footer();c.showPage()

def titlefit(s,x,y,maxwidth,size=24):
 words=simpleSplit(s,'RB',size,maxwidth)
 if len(words)>2: size=20;words=simpleSplit(s,'RB',size,maxwidth)
 for i,l in enumerate(words[:2]):text(x,y-i*(size+4),l,'RB',size,DARK)
 return y-len(words[:2])*(size+4)

begin();text(M,H-52,'ELIAH & CO.','RB',20);right(RIGHT,H-48,'KITWE  /  ZAMBIA','SB',8,GOLD)
text(M,H-104,'THE PRODUCT','SB',9,GOLD);text(M,H-146,'Catalogue','RB',33,DARK)
text(M,H-174,'A closer look at the collection.','S',11,MUTED)
# Genuine storefront covers in a generous 2 x 2 grid
picks=[]
for p in products:
 name=p.get('_cover_file')
 if name:picks.append(name)
 if len(picks)==4:break
x0=M;y0=H-575;gap=8;cw=(W-2*M-gap)/2;ch=185
for i,name in enumerate(picks):fit(name,x0+(i%2)*(cw+gap),y0+(1-i//2)*(ch+gap),cw,ch)
text(M,H-604,'FASHION   /   ACCESSORIES   /   BEAUTY   /   ELECTRONICS','SB',7.5,GOLD)
wrap(M,H-632,'Browse website photos, explore the options and find delivery prices at the back.',W-2*M,'S',10,15,MUTED)
text(M,87,'DECEMBER 2026  •  PRICES IN ZAMBIAN KWACHA','SB',8,GOLD)
end()

for idx,p in enumerate(products,1):
 isphone=any(p is q for q in d['iphones']);category='Phones' if isphone else p.get('category','Product');name=p.get('name','Product');price=p.get('total',0) if isphone else p.get('unitPrice',0);variants=p.get('variants')
 if isphone and variants is None:variants=[{'color':x} for x in ('Black','White','Silver','Gold')]
 variants=variants or [];gallery=p.get('gallery') or [];cover=p.get('_cover_file');example=False
 if not cover:
  first=next((z for z in gallery if z.get('type')=='image' and z.get('_file')),None)
  if first:cover=first['_file'];example=bool(first.get('example'))
 begin(category);text(M,H-77,f'{idx:02d}  /  THE COLLECTION','SB',8,GOLD);titlefit(name,M,H-105,W-2*M,23)
 y=H-435;ok=fit(cover,M,y,W-2*M,285)
 if not ok:text(M+10,y+12,'Cover photo unavailable','S',8,MUTED)
 if example:
  rect(M+6,y+6,91,18,WHITE,2);text(M+11,y+12,'EXAMPLE IMAGE','SB',7,GOLD)
 text(M,y-29,'K{:,.2f}'.format(price),'SB',20,GOLD)
 if p.get('badge'):right(RIGHT,y-24,str(p['badge']).upper(),'SB',8,GOLD)
 if isphone:right(RIGHT,y-38,'CONDITION: '+str(p.get('condition','Please enquire')),'SB',7,MUTED)
 y2=wrap(M,y-54,p.get('description') or 'Please contact us for product details.',W-2*M,'S',10,15,DARK,3)
 if p.get('details'):y2=wrap(M,y2-4,p['details'],W-2*M,'S',8.5,12,MUTED,3)
 names=[v.get('color','') for v in variants if v.get('color')]
 if names:
  text(M,y2-5,'OPTIONS','SB',7.5,GOLD);wrap(M,y2-23,'  /  '.join(names),W-2*M,'S',8.6,13,DARK,5)
 end()
 # Place all gallery images followed by all option photos, clearly labelled.
 sections=[]
 galleryimgs=[g for g in gallery if g.get('type')=='image']
 if galleryimgs: sections.append(('PRODUCT PHOTO GALLERY',[(g.get('_file'),'Example image' if g.get('example') else f'Gallery photo {i+1}') for i,g in enumerate(galleryimgs)]))
 withpics=[v for v in variants if v.get('_file')]
 if withpics:sections.append(('OPTIONS & COLOURS',[(v['_file'],v.get('color','Option')) for v in withpics]))
 for heading,items in sections:
  for start in range(0,len(items),4):
   begin(category);text(M,H-77,f'{idx:02d}  /  {heading}','SB',8,GOLD)
   titlefit(name,M,H-103,W-2*M,17)
   cw=(W-2*M-12)/2;ch=258;top=H-135
   for j,(file,caption) in enumerate(items[start:start+4]):
    col=j%2;row=j//2;x=M+col*(cw+12);y=top-(row+1)*ch-row*12
    ok=fit(file,x,y+25,cw,230)
    rect(x,y,cw,25,colors.HexColor('#f0ebe4'))
    text(x+9,y+7,caption if ok else caption+' — unavailable','SB',7.5,DARK)
   end()

# Compact delivery tables, two balanced columns per page.
entries=[]
for province in dict.fromkeys(x.get('province','Other') for x in d['deliveryLocations']):
 entries.append(('header',province,''))
 for x in d['deliveryLocations']:
  if x.get('province','Other')==province:entries.append(('row',x['name'],'K{:,.2f}'.format(x['fee'])))
capacity=28; chunks=[entries[i:i+capacity*2] for i in range(0,len(entries),capacity*2)]
for n,chunk in enumerate(chunks):
 begin('Delivery guide');text(M,H-77,'DELIVERY ACROSS ZAMBIA','SB',8,GOLD);text(M,H-106,'Delivery prices','RB',23)
 text(M,H-127,'Fees are added to your order. Please confirm before paying.','S',9,MUTED)
 cw=(W-2*M-16)/2
 for j,(kind,name,fee) in enumerate(chunk):
  column=j//capacity; row=j%capacity;x=M+column*(cw+16);y=H-154-row*21
  if kind=='header':rect(x,y-5,cw,19,BEIGE,2);text(x+7,y, name.upper(),'SB',8,GOLD)
  else:
   clip=simpleSplit(name,'S',8.5,cw-63);display=clip[0] if clip else name
   text(x+7,y,display,'S',8.5,DARK);right(x+cw-7,y,fee,'SB',8.5,DARK)
 if n==len(chunks)-1:
  text(M,92,'CALL / WHATSAPP   +260 776070758','SB',9,GOLD)
  text(M,75,'eliahco.vercel.app  •  Kitwe, Zambia','S',9,MUTED)
 end()
c.save()
summary={'pages':page,'products':len(products),'drawn_images':photos,'failed_decode':len(missing),'download_errors':d['image_errors'],'delivery_count':len(d['deliveryLocations']),'bytes':out.stat().st_size}
pathlib.Path('deliverables/catalogue-check.json').write_text(json.dumps(summary,ensure_ascii=False));print(json.dumps(summary,ensure_ascii=False))
