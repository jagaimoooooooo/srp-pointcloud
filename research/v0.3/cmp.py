import numpy as np
a=np.fromfile('/tmp/orig.raw',dtype=np.uint32).reshape(-1,9);b=np.fromfile('/tmp/restored.raw',dtype=np.uint32).reshape(-1,9)
s=lambda w:w[np.lexsort(w.T[::-1])]
A,B=s(a),s(b);print('rows',A.shape,B.shape,'xyz identical',np.array_equal(A[:,:3],B[:,:3]),'all 36 bytes identical',np.array_equal(A,B))
