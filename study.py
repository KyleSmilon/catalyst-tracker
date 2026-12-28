import pandas as pd
u,c,v,f=[pd.read_pickle(f'store/{x}.pkl') for x in 'ucvf']; print(len(u),c.shape,c.notna().sum().describe(),len(f)); print(u.head().to_string()); print(c.index[[0,-1]])
