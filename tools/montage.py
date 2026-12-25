import sys
from PIL import Image
out,cols,*fs=sys.argv[1:];cols=int(cols);im=[Image.open(f).convert('RGB') for f in fs];w=int(1600/cols);ims=[i.resize((w,int(i.height*w/i.width))) for i in im];h=max(i.height for i in ims);r=(len(ims)+cols-1)//cols;o=Image.new('RGB',(w*cols,h*r))
for k,i in enumerate(ims):o.paste(i,((k%cols)*w,(k//cols)*h))
o.save(out,quality=88)
