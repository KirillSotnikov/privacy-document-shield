# Independent reference implementations (Python) to cross-check the TS validators.
def luhn(s):
    t=0
    for i,ch in enumerate(reversed(s)):
        d=int(ch)
        if i%2: d=d*2-9 if d*2>9 else d*2
        t+=d
    return t%10==0
def de(d):
    p=10
    for ch in d[:10]:
        s=(int(ch)+p)%10 or 10
        p=(s*2)%11
    c=11-p
    return (0 if c==10 else c)==int(d[10])
def rnokpp_check(d9):
    w=[-1,5,7,9,4,6,10,5,7]
    return (sum(int(a)*b for a,b in zip(d9,w))%11)%10
def unzr_check(d12):
    return sum(int(a)*[7,3,1][i%3] for i,a in enumerate(d12))%10
def mrzcd(f):
    v=lambda c: int(c) if c.isdigit() else (ord(c)-55 if c.isalpha() else 0)
    return sum(v(c)*[7,3,1][i%3] for i,c in enumerate(f))%10
print('DE 86095742719', de('86095742719'))
print('DE 65929970489', de('65929970489'))
print('SIN 046454286', luhn('046454286'))
print('SIN 130692544', luhn('130692544'))
d9='318471069'; print('RNOKPP', d9+str(rnokpp_check(d9)))
d9='245678901'; print('RNOKPP', d9+str(rnokpp_check(d9)))
u='199001010012'; print('UNZR', u[:8]+'-'+u[8:]+str(unzr_check(u)))
l2='L898902C36UTO7408122F1204159ZE184226B<<<<<10'
print('TD3', mrzcd(l2[0:9])==int(l2[9]), mrzcd(l2[13:19])==int(l2[19]), mrzcd(l2[21:27])==int(l2[27]), mrzcd(l2[28:42])==int(l2[42]), mrzcd(l2[0:10]+l2[13:20]+l2[21:43])==int(l2[43]))
a='I<UTOD231458907<<<<<<<<<<<<<<<'; b='7408122F1204159UTO<<<<<<<<<<<6'
print('TD1', mrzcd(a[5:14])==int(a[14]), mrzcd(b[0:6])==int(b[6]), mrzcd(b[8:14])==int(b[14]), mrzcd(a[5:30]+b[0:7]+b[8:15]+b[18:29])==int(b[29]))
