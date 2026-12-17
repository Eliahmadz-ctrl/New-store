import json, os, pathlib, io, datetime
from collections import defaultdict
from PIL import Image, ImageOps
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image as RLImage, PageBreak, KeepTogether, LongTable
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from xml.sax.saxutils import escape
P=pathlib.Path('catalogue-export'); data=json.loads((P/'catalogue.json').read_text()); out=pathlib.Path('deliverables/Eliah-Co-Illustrated-Product-Catalogue.pdf');out.parent.mkdir(exist_ok=True)
for n,f in [('Deja','DejaVuSans.ttf'),('DejaB','DejaVuSans-Bold.ttf'),('SerifB','DejaVuSerif-Bold.ttf')]:pdfmetrics.registerFont(TTFont(n,'/usr/share/fonts/truetype/dejavu/'+f))
black=colors.HexColor('#22201f');gold=colors.HexColor('#967044');muted=colors.HexColor('#69645e');tan=colors.HexColor('#f3eee7');line=colors.HexColor('#e8e0d6')
styles={
 'brand':ParagraphStyle('brand',fontName='SerifB',fontSize=28,leading=35,textColor=black,spaceAfter=12),
 'title':ParagraphStyle('title',fontName='SerifB',fontSize=21,leading=27,textColor=black,spaceAfter=10),
 'section':ParagraphStyle('section',fontName='SerifB',fontSize=14,leading=19,textColor=black,spaceBefore=10,spaceAfter=7),
 'body':ParagraphStyle('body',fontName='Deja',fontSize=9,leading=14,textColor=black,spaceAfter=6),
 'small':ParagraphStyle('small',fontName='Deja',fontSize=7.5,leading=11,textColor=muted,spaceAfter=4),
 'label':ParagraphStyle('label',fontName='DejaB',fontSize=7,leading=10,textColor=gold,spaceBefore=2,spaceAfter=5),
 'caption':ParagraphStyle('caption',fontName='Deja',fontSize=7.3,leading=10,textColor=black,alignment=TA_CENTER),
 'price':ParagraphStyle('price',fontName='DejaB',fontSize=18,leading=24,textColor=gold,spaceBefore=8,spaceAfter=8),
}
def para(t,sty='body'):return Paragraph(escape(str(t)).replace('\n','<br/>'),styles[sty])
def photo(name,w,h):
 if not name:return None
 try:
  im=Image.open(P/'images'/name);im=ImageOps.exif_transpose(im).convert('RGB'); im.thumbnail((1100,1100),Image.Resampling.LANCZOS)
  im=ImageOps.contain(im,(max(1,int(w*2)),max(1,int(h*2))),Image.Resampling.LANCZOS)
  b=io.BytesIO();im.save(b,format='JPEG',quality=83,optimize=True);b.seek(0)
  f=RLImage(b);ratio=min(w/f.imageWidth,h/f.imageHeight);f.drawWidth=f.imageWidth*ratio;f.drawHeight=f.imageHeight*ratio; f.hAlign='CENTER';return f
 except Exception: return None

def frame(canv,doc):
 canv.setStrokeColor(line);canv.line(14*mm,15*mm,196*mm,15*mm);canv.setFillColor(muted);canv.setFont('Deja',7);canv.drawString(14*mm,10*mm,'ELIAH & CO.  /  PRODUCT CATALOGUE');canv.drawRightString(196*mm,10*mm,str(doc.page))
doc=SimpleDocTemplate(str(out),pagesize=(210*mm,297*mm),rightMargin=14*mm,leftMargin=14*mm,topMargin=15*mm,bottomMargin=20*mm,title='Eliah & Co. Product Catalogue',author='Eliah & Co.')
story=[]
products=data['products']+data['iphones']
settings=data['settings']
story += [Spacer(1,25*mm),para('ELIAH & CO.','brand'),para('THE PRODUCT CATALOGUE','label'),para('Explore the collection.','title'),para('Fashion, accessories, beauty, footwear and electronics, curated for you in Zambia.','body'),Spacer(1,7*mm)]
coverpics=[]
for p in products:
 im=photo(p.get('_cover_file'),51*mm,52*mm)
 if im and len(coverpics)<6:coverpics.append(im)
if coverpics:
 while len(coverpics)<6:coverpics.append('')
 t=Table([coverpics[:3],coverpics[3:]],colWidths=[60*mm]*3,rowHeights=56*mm);t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,-1),tan),('VALIGN',(0,0),(-1,-1),'MIDDLE'),('BOX',(0,0),(-1,-1),0.4,line),('GRID',(0,0),(-1,-1),2,colors.white)]));story.extend([t,Spacer(1,8*mm)])
story += [para('Your guide to the collection','section'),para('Browse each product’s website photos, colour or style options, and current listed prices. Delivery prices are at the end.','body'),para('Prices and availability can change. Please confirm sizes, condition, specifications and delivery before ordering. Website example images are labelled.','small'),para('CATALOGUE SNAPSHOT  •  DECEMBER 2026  •  ZAMBIAN KWACHA','label'),PageBreak()]
for idx,p in enumerate(products,1):
 isphone=p in data['iphones'];category='Phones' if isphone else p.get('category','Product');price=p.get('total',0) if isphone else p.get('unitPrice',0)
 if idx>1:story.append(PageBreak())
 story += [para(f'{idx:02d}  /  {category.upper()}','label'),para(p.get('name','Product'),'title')]
 cover=photo(p.get('_cover_file'),80*mm,86*mm)
 gal=p.get('gallery') or []
 example=False
 if not cover:
  first=next((g for g in gal if g.get('_file')),None)
  if first: cover=photo(first['_file'],80*mm,86*mm);example=bool(first.get('example'))
 if not cover:cover=para('Product cover image unavailable. Please ask us for a photo.','small')
 details=[para('K{:,.2f}'.format(price),'price')]
 if p.get('badge'): details.append(para(p['badge'].upper(),'label'))
 if isphone:details.append(para('LISTED CONDITION: '+str(p.get('condition','Contact us')),'label'))
 details.append(para(p.get('description') or 'Contact us for product details.','body'))
 if p.get('details'):details.append(para(p['details'],'small'))
 if example:details.append(para('The website uses an example image for this product.','small'))
 if not p.get('_cover_file') and not gal: details.append(para('No cover photo was supplied on the website.','small'))
 tb=Table([[cover,details]],colWidths=[86*mm,90*mm]);tb.setStyle(TableStyle([('BACKGROUND',(0,0),(0,0),tan),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),8),('RIGHTPADDING',(0,0),(-1,-1),8),('TOPPADDING',(0,0),(-1,-1),9),('BOTTOMPADDING',(0,0),(-1,-1),9)]));story.append(tb)
 variants=p.get('variants')
 if isphone and variants is None:variants=[{'color':x} for x in ['Black','White','Silver','Gold']]
 if variants:
  story += [Spacer(1,5*mm),para('Available options','section'),para('Options shown as listed on the website; please check current availability.','small')]
  cells=[]
  for v in variants:
   img=photo(v.get('_file'),48*mm,40*mm)
   label=str(v.get('color','Option'));cell=[]
   if img:cell.append(img)
   cell.append(para(label,'caption'))
   cells.append(cell)
  for i in range(0,len(cells),3):
   row=cells[i:i+3]+['']*(3-len(cells[i:i+3]));t=Table([row],colWidths=[60*mm]*3);t.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'BOTTOM'),('BACKGROUND',(0,0),(-1,-1),colors.HexColor('#faf8f5')),('BOX',(0,0),(-1,-1),0.3,line),('INNERGRID',(0,0),(-1,-1),1,colors.white),('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),7)]));story += [t,Spacer(1,2*mm)]
 images=[g for g in gal if g.get('type')=='image']
 if images:
  story += [para('Product photo gallery','section'),para('Photos as shown on the website. Example images, where present, are identified.','small')]
  cells=[]
  for i,g in enumerate(images,1):
   im=photo(g.get('_file'),51*mm,52*mm);caption=('Example image' if g.get('example') else f'Photo {i}') if im else f'Photo {i} unavailable'
   cells.append(([im] if im else [])+[para(caption,'caption')])
  for i in range(0,len(cells),3):
   row=cells[i:i+3]+['']*(3-len(cells[i:i+3]));t=Table([row],colWidths=[60*mm]*3);t.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'BOTTOM'),('BACKGROUND',(0,0),(-1,-1),colors.HexColor('#faf8f5')),('BOX',(0,0),(-1,-1),0.3,line),('INNERGRID',(0,0),(-1,-1),1,colors.white),('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),7)]));story += [t,Spacer(1,2*mm)]
 if any(g.get('type')=='video' for g in gal):story.append(para('This product also has video content on the website.','small'))
 story.append(para('Questions? Call or WhatsApp +260 776070758  •  eliahco.vercel.app','small'))
story += [PageBreak(),para('DELIVERY GUIDE','label'),para('Delivery across Zambia','title'),para('Choose your destination below. Delivery is added to your order. Prices may change; please confirm your location and fee before paying.','body')]
groups=defaultdict(list)
for v in data['deliveryLocations']:groups[v.get('province','Other')].append(v)
for province,locs in groups.items():
 story.append(para(province,'section'))
 vals=[]
 for d in locs: vals.append([para(d.get('name',''),'body'),para('K{:,.2f}'.format(d.get('fee',0)),'body')])
 t=LongTable(vals,colWidths=[143*mm,35*mm],repeatRows=0,hAlign='LEFT');t.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('ROWBACKGROUNDS',(0,0),(-1,-1),[colors.white,colors.HexColor('#faf8f5')]),('LINEBELOW',(0,0),(-1,-1),.25,line),('LEFTPADDING',(0,0),(-1,-1),5),('RIGHTPADDING',(0,0),(-1,-1),5),('TOPPADDING',(0,0),(-1,-1),3),('BOTTOMPADDING',(0,0),(-1,-1),1)]));story += [t,Spacer(1,3*mm)]
story += [Spacer(1,5*mm),para('Need help placing an order?','section'),para('Call or WhatsApp +260 776070758  |  Kitwe, Zambia','body'),para('Browse the live collection: https://eliahco.vercel.app','body'),para('Prices and availability are a snapshot and may change. Please confirm the product, options and delivery fees before ordering.','small')]
doc.build(story,onFirstPage=frame,onLaterPages=frame)
print('Generated',out,'bytes',out.stat().st_size,'downloaded failures',len(data['image_errors']))
print('Missing image details:',json.dumps(data['image_errors'])[:5000])
