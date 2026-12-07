import * as React from 'react';
import {clsx} from 'clsx';
export function Button({className,variant='default',...props}:React.ButtonHTMLAttributes<HTMLButtonElement>&{variant?:'default'|'outline'}){return <button className={clsx(variant==='default'?'primary':'secondary',className)} {...props}/>}
