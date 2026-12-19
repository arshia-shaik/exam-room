import pathlib
d=pathlib.Path(__file__).parent
h=(d/'shell.html').read_text(encoding='utf-8')
for tag,f in [('/*CSS*/','app.css'),('/*EXTRACT*/','extract.js'),('/*SCRIPT*/','script.js'),('/*APP*/','app.js')]:
    h=h.replace(tag,(d/f).read_text(encoding='utf-8'))
(d/'Exam_Room.html').write_text(h,encoding='utf-8',newline='\n'); print('built', len(h))
