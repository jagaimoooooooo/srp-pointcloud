import numpy as np,json
m=json.load(open('nodes.json'));print(m['scale'],m['offset'],m['rl'])
dt=np.dtype([('x','<i4'),('y','<i4'),('z','<i4'),('i','<u2'),('ret','u1'),('flg','u1'),('cls','u1'),('ud','u1'),('ang','<i2'),('src','<u2'),('gps','<f8'),('r','<u2'),('g','<u2'),('b','<u2')])
a=np.memmap('nodes.raw',dtype=dt,mode='r');print(len(a),dt.itemsize)
for n in dt.names:
    c=a[n];print(n,c.min(),c.max(),len(np.unique(c[::50])))
