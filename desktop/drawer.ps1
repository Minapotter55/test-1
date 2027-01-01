$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class Till {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
 public struct Doc {public string name,output,type;}
 [DllImport("winspool.drv",CharSet=CharSet.Unicode)]static extern bool OpenPrinter(string name,out IntPtr h,IntPtr zero);
 [DllImport("winspool.drv",CharSet=CharSet.Unicode)]static extern int StartDocPrinter(IntPtr h,int level,ref Doc doc);
 [DllImport("winspool.drv")]static extern bool EndDocPrinter(IntPtr h);
 [DllImport("winspool.drv")]static extern bool ClosePrinter(IntPtr h);
 [DllImport("winspool.drv")]static extern bool WritePrinter(IntPtr h,byte[] bytes,int size,out int written);
 public static void Pulse(string name){
  IntPtr h; if(!OpenPrinter(name,out h,IntPtr.Zero))throw new Exception();
  try{Doc doc=new Doc{name="Drawer",type="RAW"};
   if(StartDocPrinter(h,1,ref doc)==0)throw new Exception();
   try{int n;if(!WritePrinter(h,new byte[]{27,112,0,25,250},5,out n)||n!=5)throw new Exception();}
   finally{EndDocPrinter(h);}
  }finally{ClosePrinter(h);}
 }
}
'@
[Till]::Pulse($env:POS_PRINTER)
