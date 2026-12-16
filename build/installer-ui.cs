using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

namespace ToZ.Setup {
  static class Palette {
    public static Rectangle R(Graphics g,int x,int y,int w,int h){float k=g.DpiX/96f;return new Rectangle((int)(x*k),(int)(y*k),(int)(w*k),(int)(h*k));}
    public static Point P(Graphics g,int x,int y){float k=g.DpiX/96f;return new Point((int)(x*k),(int)(y*k));}
    public static readonly Color Paper=Color.FromArgb(24,22,30),Side=Color.FromArgb(28,25,33),
      Chrome=Color.FromArgb(66,61,76),Line=Color.FromArgb(62,255,255,255),
      Ink=Color.FromArgb(250,248,253),Muted=Color.FromArgb(197,190,208);
    // Sample the same window-space wash for panels and owner-drawn child corners.
    public static void ClearSurface(Graphics g,Control c){
      if(c.Parent is SoftPanel){g.Clear(c.Parent.BackColor);return;}
      var form=c.FindForm();
      if(form==null){g.Clear(Paper);return;}
      int x=0,y=0;
      for(Control node=c;node!=form;node=node.Parent){x-=node.Left;y-=node.Top;}
      var bounds=new Rectangle(x,y,form.ClientSize.Width,form.ClientSize.Height);
      using(var wash=new LinearGradientBrush(bounds,Paper,Color.FromArgb(53,43,72),55f)){
        wash.InterpolationColors=new ColorBlend{
          Colors=new[]{Paper,Color.FromArgb(31,28,39),Color.FromArgb(48,41,65),Color.FromArgb(33,30,43)},
          Positions=new[]{0f,.35f,.77f,1f}};
        g.FillRectangle(wash,bounds);
      }
      using(var warmth=new LinearGradientBrush(bounds,Color.FromArgb(100,188,93,55),Color.Transparent,315f)){
        warmth.Blend=new Blend{Factors=new[]{0f,1f,1f},Positions=new[]{0f,.53f,1f}};
        g.FillRectangle(warmth,bounds);
      }
    }
    public static void Card(Graphics g,Control c,bool selected){
      bool hot=c.Enabled && c.ClientRectangle.Contains(c.PointToClient(Cursor.Position));
      int alpha=(selected?32:12)+(hot?9:0);
      using(var shape=Round(new Rectangle(1,1,c.Width-3,c.Height-3),(int)(16*g.DpiX/96)))
      using(var fill=new LinearGradientBrush(c.ClientRectangle,Color.FromArgb(alpha+7,255,255,255),Color.FromArgb(alpha,255,255,255),75f))
      using(var edge=new Pen(Color.FromArgb(selected?92:38,255,255,255))){
        g.FillPath(fill,shape);g.DrawPath(edge,shape);
      }
    }
    public static void Track(Control c){
      c.MouseEnter+=(s,e)=>c.Invalidate();c.MouseLeave+=(s,e)=>c.Invalidate();
    }
    public static GraphicsPath Round(Rectangle r,int radius){var p=new GraphicsPath();int d=radius*2;p.AddArc(r.X,r.Y,d,d,180,90);p.AddArc(r.Right-d,r.Y,d,d,270,90);p.AddArc(r.Right-d,r.Bottom-d,d,d,0,90);p.AddArc(r.X,r.Bottom-d,d,d,90,90);p.CloseFigure();return p;}
  }
  class GlassPanel:Panel {
    public GlassPanel(){DoubleBuffered=true;ResizeRedraw=true;}
    protected override void OnPaintBackground(PaintEventArgs e){
      Palette.ClearSurface(e.Graphics,this);
      using(var edge=new Pen(Color.FromArgb(26,255,255,255))){
        if(Dock==DockStyle.Left)e.Graphics.DrawLine(edge,Width-1,0,Width-1,Height);
        if(Dock==DockStyle.Bottom)e.Graphics.DrawLine(edge,0,0,Width,0);
      }
    }
  }
  class WindowAction:Button {
    readonly bool close;
    public WindowAction(bool closeWindow){
      close=closeWindow;AccessibleName=close?"关闭":"最小化";
      Anchor=AnchorStyles.Top|AnchorStyles.Right;Cursor=Cursors.Hand;
      SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);
      Palette.Track(this);
    }
    protected override void OnPaint(PaintEventArgs e){
      var g=e.Graphics;Palette.ClearSurface(g,this);g.SmoothingMode=SmoothingMode.AntiAlias;
      bool hot=Enabled && ClientRectangle.Contains(PointToClient(Cursor.Position));
      using(var tint=new SolidBrush(hot&&close?Color.FromArgb(188,192,66,79):Color.FromArgb(hot?40:17,255,255,255)))
        g.FillEllipse(tint,1,1,Width-2,Height-2);
      float x=Width/2f,y=Height/2f,r=Width*.15f;
      using(var pen=new Pen(Enabled?Palette.Ink:Palette.Muted,Math.Max(1f,Width/25f))){
        if(close){g.DrawLine(pen,x-r,y-r,x+r,y+r);g.DrawLine(pen,x-r,y+r,x+r,y-r);}
        else g.DrawLine(pen,x-r,y,x+r,y);
        if(Focused&&ShowFocusCues)g.DrawEllipse(pen,2,2,Width-4,Height-4);
      }
    }
  }
  class StepLabel:Label {
    protected override void OnPaint(PaintEventArgs e){
      var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;
      if(ForeColor==Palette.Ink){
        using(var pill=Palette.Round(new Rectangle(0,0,Width-1,Height-1),(Height-1)/2))
        using(var fill=new SolidBrush(Color.FromArgb(27,255,255,255)))g.FillPath(fill,pill);
      }
      var r=ClientRectangle;r.X+=Height/2;r.Width-=Height/2;
      TextRenderer.DrawText(g,Text,Font,r,ForeColor,TextFormatFlags.VerticalCenter|TextFormatFlags.Left);
    }
  }
  class SoftPanel:Panel {
    public SoftPanel(){DoubleBuffered=true;BackColor=Color.FromArgb(52,48,62);}
    protected override void OnPaintBackground(PaintEventArgs e){ /* Owner draws the whole surface. */ }
    protected override void OnPaint(PaintEventArgs e){Palette.ClearSurface(e.Graphics,this);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;using(var shape=Palette.Round(new Rectangle(0,0,Width-1,Height-1),(int)(15*e.Graphics.DpiX/96)))using(var pen=new Pen(Palette.Line))using(var fill=new SolidBrush(BackColor)){e.Graphics.FillPath(fill,shape);e.Graphics.DrawPath(pen,shape);}base.OnPaint(e);}
  }
  class SoftButton:Button {
    public bool Primary;
    public SoftButton(){Palette.Track(this);SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw,true);UseVisualStyleBackColor=false;BackColor=Palette.Chrome;FlatStyle=FlatStyle.Flat;FlatAppearance.BorderSize=0;Cursor=Cursors.Hand;Font=new Font("Microsoft YaHei UI",10);}
    protected override void OnPaintBackground(PaintEventArgs e){ /* Owner draws the whole surface. */ }
    protected override void OnPaint(PaintEventArgs e){Palette.ClearSurface(e.Graphics,this);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;var fill=Primary&&Enabled?Color.FromArgb(245,242,249):Palette.Chrome;
      if(Enabled&&ClientRectangle.Contains(PointToClient(Cursor.Position))){
        bool pressed=(Control.MouseButtons & MouseButtons.Left)!=0;
        fill=Primary?(pressed?Color.FromArgb(217,211,226):Color.White):(pressed?Color.FromArgb(94,87,107):Color.FromArgb(82,76,94));
      }
      using(var shape=Palette.Round(new Rectangle(1,1,Width-3,Height-3),(Height-3)/2))using(var brush=new SolidBrush(fill))using(var border=new Pen(Primary?fill:Palette.Line)){e.Graphics.FillPath(brush,shape);e.Graphics.DrawPath(border,shape);}var ink=Enabled?(Primary?Palette.Paper:Palette.Ink):Palette.Muted;TextRenderer.DrawText(e.Graphics,Text,Font,ClientRectangle,ink,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(e.Graphics,new Rectangle(5,5,Width-10,Height-10),ink,fill);}
  }
  class ChoiceCard:RadioButton {
    public string Note="";
    public ChoiceCard(){Palette.Track(this);SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw,true);UseVisualStyleBackColor=false;Font=new Font("Microsoft YaHei UI",11);BackColor=Palette.Paper;ForeColor=Palette.Ink;Cursor=Cursors.Hand;}
    protected override void OnPaintBackground(PaintEventArgs e){ /* Owner draws the whole surface. */ }
    protected override void OnPaint(PaintEventArgs e){Palette.ClearSurface(e.Graphics,this);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;Palette.Card(e.Graphics,this,Checked);using(var pen=new Pen(Checked?Palette.Ink:Palette.Muted,1.5f))e.Graphics.DrawEllipse(pen,Palette.R(e.Graphics,20,25,16,16));if(Checked)using(var b=new SolidBrush(Palette.Ink))e.Graphics.FillEllipse(b,Palette.R(e.Graphics,24,29,8,8));TextRenderer.DrawText(e.Graphics,Text,Font,Palette.R(e.Graphics,52,20,(int)(Width/(e.Graphics.DpiX/96f))-70,28),Palette.Ink,TextFormatFlags.Left);using(var f=new Font("Microsoft YaHei UI",9))TextRenderer.DrawText(e.Graphics,Note,f,Palette.R(e.Graphics,52,51,(int)(Width/(e.Graphics.DpiX/96f))-70,26),Palette.Muted,TextFormatFlags.Left);if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(e.Graphics,new Rectangle(8,8,Width-16,Height-16));}
    protected override void OnCheckedChanged(EventArgs e){Invalidate();base.OnCheckedChanged(e);}
  }
  class HabitCard:CheckBox {
    public string Note="";
    public HabitCard(){Palette.Track(this);SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw,true);UseVisualStyleBackColor=false;Font=new Font("Microsoft YaHei UI",11);BackColor=Palette.Paper;ForeColor=Palette.Ink;Cursor=Cursors.Hand;}
    protected override void OnPaintBackground(PaintEventArgs e){ /* Owner draws the whole surface. */ }
    protected override void OnPaint(PaintEventArgs e){Palette.ClearSurface(e.Graphics,this);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;Palette.Card(e.Graphics,this,Checked);using(var pen=new Pen(Palette.Muted,1.5f))e.Graphics.DrawRectangle(pen,Palette.R(e.Graphics,20,26,16,16));if(Checked)using(var pen=new Pen(Palette.Ink,2)){e.Graphics.DrawLines(pen,new[]{Palette.P(e.Graphics,23,34),Palette.P(e.Graphics,28,39),Palette.P(e.Graphics,34,29)});}TextRenderer.DrawText(e.Graphics,Text,Font,Palette.R(e.Graphics,52,19,(int)(Width/(e.Graphics.DpiX/96f))-70,28),Palette.Ink,TextFormatFlags.Left);using(var f=new Font("Microsoft YaHei UI",9))TextRenderer.DrawText(e.Graphics,Note,f,Palette.R(e.Graphics,52,50,(int)(Width/(e.Graphics.DpiX/96f))-70,40),Palette.Muted,TextFormatFlags.WordBreak);if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(e.Graphics,new Rectangle(8,8,Width-16,Height-16));}
    protected override void OnCheckedChanged(EventArgs e){Invalidate();base.OnCheckedChanged(e);}
  }
  class SetupProgress {public int Percent;public string Message;public SetupProgress(int percent,string message){Percent=percent;Message=message;}}
  class ProgressCaption:Control {
    public string Message="正在准备安装文件";public int Percent;
    public ProgressCaption(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw,true);}
    protected override void OnPaint(PaintEventArgs e){Palette.ClearSurface(e.Graphics,this);var left=ClientRectangle;left.Width-=80;TextRenderer.DrawText(e.Graphics,Message+" · 阶段进度",Font,left,Palette.Muted,TextFormatFlags.Left|TextFormatFlags.Top|TextFormatFlags.EndEllipsis);TextRenderer.DrawText(e.Graphics,Percent+"%",Font,ClientRectangle,Palette.Muted,TextFormatFlags.Right|TextFormatFlags.Top);}
  }
  class QuietProgress:Control {
    int value;
    public int Value{get{return value;}set{this.value=Math.Max(0,Math.Min(100,value));Invalidate();}}
    public QuietProgress(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw,true);}
    protected override void OnPaint(PaintEventArgs e){Palette.ClearSurface(e.Graphics,this);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;var rect=new Rectangle(0,0,Width-1,Height-1);int radius=Math.Max(1,rect.Height/2);using(var track=Palette.Round(rect,radius))using(var brush=new SolidBrush(Color.FromArgb(66,60,78))){e.Graphics.FillPath(brush,track);if(value>0){var clip=e.Graphics.Save();e.Graphics.SetClip(track);using(var fill=Palette.Round(new Rectangle(0,0,Math.Max(rect.Height,(int)(rect.Width*value/100f)),rect.Height),radius))using(var ink=new SolidBrush(Color.FromArgb(111,203,166)))e.Graphics.FillPath(ink,fill);e.Graphics.Restore(clip);}}}
  }
  static class InstallEngine {
    internal const string InstallKey=@"Software\1d101d23-307c-5be8-9c21-3a83d6538425";
    internal const string RunKey=@"Software\Microsoft\Windows\CurrentVersion\Run";
    internal static string ValidatePath(string value){
      if(String.IsNullOrWhiteSpace(value)||value.Length<3||!Char.IsLetter(value[0])||value[1]!=':'||(value[2]!='\\'&&value[2]!='/')||value.IndexOfAny(new[]{'"','\r','\n','\0'})>=0)throw new ArgumentException("请选择本机磁盘中的完整安装目录。");
      string full=Path.GetFullPath(value.Trim()).TrimEnd('\\','/');
      if(full.Length>220||full.Length<=Path.GetPathRoot(full).TrimEnd('\\').Length||new[]{Environment.GetFolderPath(Environment.SpecialFolder.Windows),Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86)}.Any(p=>String.Equals(p.TrimEnd('\\'),full,StringComparison.OrdinalIgnoreCase)))throw new ArgumentException("请为 ToZ 选择单独的程序文件夹，路径长度不超过 220 个字符。");
      return full;
    }
    internal static string Arguments(bool all,string directory,bool desktop,bool menu){return "/S "+(all?"/allusers":"/currentuser")+" /HOSTSTARTUP=1 /DESKTOP="+(desktop?"1":"0")+" /STARTMENU="+(menu?"1":"0")+" /D="+ValidatePath(directory);}
    internal static string Existing(bool all){using(var key=(all?Registry.LocalMachine:Registry.CurrentUser).OpenSubKey(InstallKey)){return key==null?null:key.GetValue("InstallLocation") as string;}}
    internal static bool Startup(){using(var key=Registry.CurrentUser.OpenSubKey(RunKey)){return key!=null&&!String.IsNullOrEmpty(key.GetValue("ToZ") as string);}}
    internal static void SetStartup(bool enabled,string executable){using(var key=Registry.CurrentUser.CreateSubKey(RunKey)){if(enabled)key.SetValue("ToZ","\""+executable+"\" --autostart");else key.DeleteValue("ToZ",false);}}
    internal static int Run(bool all,string directory,bool desktop,bool menu,IProgress<SetupProgress> progress=null){
#if UI_PREVIEW
      throw new InvalidOperationException("隔离界面验收程序禁止执行安装。");
#else
      string temp=Path.Combine(Path.GetTempPath(),"ToZ-Setup-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(temp);string engine=Path.Combine(temp,"ToZ-Engine.exe");
      try{
        using(var input=Assembly.GetExecutingAssembly().GetManifestResourceStream("ToZ.Engine"))using(var output=File.Create(engine)){if(input==null)throw new InvalidDataException("缺少安装引擎，请重新获取完整安装包。");var buffer=new byte[1024*1024];long copied=0;int count;while((count=input.Read(buffer,0,buffer.Length))>0){output.Write(buffer,0,count);copied+=count;if(progress!=null)progress.Report(new SetupProgress((int)(copied*20/input.Length),"正在准备安装文件"));}}
        if(progress!=null)progress.Report(new SetupProgress(20,"正在校验安装文件"));
        using(var sha=SHA256.Create())using(var file=File.OpenRead(engine)){if(BitConverter.ToString(sha.ComputeHash(file)).Replace("-","").ToLowerInvariant()!=BuildInfo.EngineSha256)throw new InvalidDataException("安装引擎校验失败，请重新获取安装包。");}
        if(progress!=null)progress.Report(new SetupProgress(30,all?"等待管理员授权并安装":"正在安装程序"));
        var start=new ProcessStartInfo(engine,Arguments(all,directory,desktop,menu)){UseShellExecute=all,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden};if(all)start.Verb="runas";
        using(var process=Process.Start(start)){process.WaitForExit();return process.ExitCode;}
      }finally{try{if(File.Exists(engine))File.Delete(engine);Directory.Delete(temp,false);}catch(IOException){}catch(UnauthorizedAccessException){}}
#endif
    }
  }
  class InstallerForm:Form {
    Panel content,side,footer;Label status,stepOne,stepTwo,stepThree;SoftButton next,back,cancel;ChoiceCard current,all;TextBox pathInput;HabitCard desktopChoice,menuChoice,startupChoice;CheckBox launch;QuietProgress installProgress;ProgressCaption progressCaption;
    int step;float uiScale=1;bool allUsers,desktop=true,startMenu=true,autoStart,busy=false,complete=false;string directory,currentPath,machinePath,notice="";
    int PageWidth{get{return (int)(content.ClientSize.Width/uiScale);}}
    void ScalePage(){if(uiScale!=1)foreach(Control control in content.Controls)control.Scale(new SizeF(uiScale,uiScale));}
    readonly Font bodyFont=new Font("Microsoft YaHei UI",11),smallFont=new Font("Microsoft YaHei UI",9),titleFont=new Font("Microsoft YaHei UI",22,FontStyle.Bold);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window,int attribute,ref int value,int size);
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr w,IntPtr l);
    WindowAction closeButton;
    void FrameMouseDown(object sender,MouseEventArgs e){
      if(e.Button!=MouseButtons.Left)return;
      var screen=((Control)sender).PointToScreen(e.Location);
      var p=PointToClient(screen);
      int edge=(int)(6*uiScale);
      bool left=p.X<edge,right=p.X>=ClientSize.Width-edge;
      // WM_NCLBUTTONDOWN: preserve the native drag and edge resize loops.
      int hit=p.Y<edge?(left?13:right?14:12):
        p.Y>=ClientSize.Height-edge?(left?16:right?17:15):
        left?10:right?11:p.Y<42*uiScale?2:0;
      if(hit==0)return;
      ReleaseCapture();
      SendMessage(Handle,0xA1,(IntPtr)hit,(IntPtr)((screen.Y<<16)|(screen.X&0xffff)));
    }
    public InstallerForm(){
      AutoScaleMode=AutoScaleMode.None;Text="ToZ 安装";FormBorderStyle=FormBorderStyle.None;ClientSize=new Size(974,690);MinimumSize=new Size(900,670);StartPosition=FormStartPosition.CenterScreen;BackColor=Palette.Paper;ForeColor=Palette.Ink;Font=bodyFont;MaximizeBox=false;
      using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("ToZ.Icon")){if(stream!=null)Icon=new Icon(stream);}
      currentPath=InstallEngine.Existing(false)??Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","ToZ");machinePath=InstallEngine.Existing(true)??Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"ToZ");allUsers=InstallEngine.Existing(false)==null&&InstallEngine.Existing(true)!=null;autoStart=InstallEngine.Startup();
#if UI_PREVIEW
      currentPath=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","ToZ");machinePath=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"ToZ");allUsers=false;autoStart=false;
#endif
      directory=allUsers?machinePath:currentPath;
      side=new GlassPanel{Dock=DockStyle.Left,Width=250,BackColor=Palette.Side,Padding=new Padding(32)};footer=new GlassPanel{Dock=DockStyle.Bottom,Height=86,BackColor=Palette.Chrome};content=new GlassPanel{Dock=DockStyle.Fill,BackColor=Palette.Paper,AutoScroll=true,Padding=new Padding(40)};
      foreach(Control surface in new Control[]{side,content,footer}){
        surface.MouseDown+=FrameMouseDown;
        surface.MouseMove+=(s,e)=>{
          var pos=PointToClient(Cursor.Position);
          int margin=(int)(6*uiScale);
          bool x=pos.X<margin||pos.X>=ClientSize.Width-margin;
          bool y=pos.Y<margin||pos.Y>=ClientSize.Height-margin;
          ((Control)s).Cursor=x&&y?((pos.X<margin)==(pos.Y<margin)?Cursors.SizeNWSE:Cursors.SizeNESW):x?Cursors.SizeWE:y?Cursors.SizeNS:Cursors.Default;
        };
      }
      Controls.Add(content);Controls.Add(side);Controls.Add(footer);
      var logo=new PictureBox{Bounds=new Rectangle(32,38,68,68),BackColor=Color.Transparent,SizeMode=PictureBoxSizeMode.Zoom};using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("ToZ.Brand")){if(stream!=null)using(var source=Image.FromStream(stream))logo.Image=new Bitmap(source);}side.Controls.Add(logo);
      AddLabel(side,"ToZ",new Rectangle(32,128,180,42),new Font("Segoe UI",20,FontStyle.Bold),Palette.Ink);AddLabel(side,"让开始有迹可循。",new Rectangle(32,176,190,25),smallFont,Palette.Muted);
      stepOne=AddLabel(side,"❶   安装位置",new Rectangle(19,249,212,42),bodyFont,Palette.Ink,true);stepTwo=AddLabel(side,"②   使用习惯",new Rectangle(19,301,212,42),bodyFont,Palette.Muted,true);stepThree=AddLabel(side,"③   准备就绪",new Rectangle(19,353,212,42),bodyFont,Palette.Muted,true);
      var platform=AddLabel(side,"Windows · x64\nToZ "+BuildInfo.Version,new Rectangle(32,side.Height-92,200,55),smallFont,Palette.Muted);platform.Anchor=AnchorStyles.Left|AnchorStyles.Bottom;
      status=AddLabel(footer,"◇  本地优先，无需账户",new Rectangle(28,30,370,30),smallFont,Palette.Muted);next=new SoftButton{Text="继续  →",Primary=true,Bounds=new Rectangle(848,20,98,46),Anchor=AnchorStyles.Right|AnchorStyles.Bottom};back=new SoftButton{Text="上一步",Bounds=new Rectangle(662,20,90,46),Anchor=AnchorStyles.Right|AnchorStyles.Bottom};cancel=new SoftButton{Text="取消",Bounds=new Rectangle(764,20,72,46),Anchor=AnchorStyles.Right|AnchorStyles.Bottom};footer.Controls.AddRange(new Control[]{next,back,cancel});AcceptButton=next;CancelButton=cancel;next.Click+=async(s,e)=>await Next();back.Click+=(s,e)=>{SavePage();ShowStep(Math.Max(0,step-1));};cancel.Click+=(s,e)=>Close();FormClosing+=(s,e)=>{if(busy)e.Cancel=true;};Shown+=(s,e)=>ApplyCorners();ShowStep(0);
      using(var graphics=CreateGraphics())uiScale=graphics.DpiX/96f;
      if(uiScale!=1)Scale(new SizeF(uiScale,uiScale));
    }
    protected override void OnResize(EventArgs e){base.OnResize(e);Invalidate(true);}
    protected override void OnHandleCreated(EventArgs e){base.OnHandleCreated(e);ApplyCorners();}
    void ApplyCorners(){try{int round=2;DwmSetWindowAttribute(Handle,33,ref round,4);}catch(DllNotFoundException){}catch(EntryPointNotFoundException){}}
    static Label AddLabel(Control parent,string text,Rectangle bounds,Font font,Color color,bool stepLabel=false){
      Label label=stepLabel?new StepLabel():new Label();
      label.Text=text;label.Bounds=bounds;label.Font=font;label.ForeColor=color;
      label.BackColor=Color.Transparent;label.AutoSize=false;parent.Controls.Add(label);
      return label;
    }
    Label Copy(string text,int y,int height){var label=AddLabel(content,text,new Rectangle(40,y,PageWidth-80,height),smallFont,Palette.Muted);label.Anchor=AnchorStyles.Top|AnchorStyles.Left|AnchorStyles.Right;return label;}
    void Heading(string title,string intro){
      var minimize=new WindowAction(false){Bounds=new Rectangle(PageWidth-84,11,30,30)};
      closeButton=new WindowAction(true){Bounds=new Rectangle(PageWidth-46,11,30,30)};
      minimize.Click+=(s,e)=>WindowState=FormWindowState.Minimized;
      closeButton.Click+=(s,e)=>Close();
      content.Controls.AddRange(new Control[]{minimize,closeButton});
      var heading=AddLabel(content,title,new Rectangle(40,42,PageWidth-80,50),titleFont,Palette.Ink);heading.Anchor=AnchorStyles.Top|AnchorStyles.Left|AnchorStyles.Right;var summary=Copy(intro,106,60);summary.Font=bodyFont;}
    void ShowStep(int value){
      content.SuspendLayout();
      step=value;foreach(Control control in content.Controls.Cast<Control>().ToArray())control.Dispose();content.Controls.Clear();content.AutoScrollPosition=Point.Empty;back.Visible=step>0&&step<3;next.Text=step==2?"开始安装":step==3?"完成  →":"继续  →";cancel.Visible=step!=3;stepOne.Text=step==0?"❶   安装位置":"①   安装位置";stepTwo.Text=step==1?"❷   使用习惯":"②   使用习惯";stepThree.Text=step>=2?"❸   准备就绪":"③   准备就绪";stepOne.ForeColor=step==0?Palette.Ink:Palette.Muted;stepTwo.ForeColor=step==1?Palette.Ink:Palette.Muted;stepThree.ForeColor=step>=2?Palette.Ink:Palette.Muted;status.Text=String.IsNullOrEmpty(notice)?"◇  本地优先，无需账户":notice;
      if(step==0)LocationPage();else if(step==1)HabitsPage();else if(step==2)ReadyPage();else FinishPage();
      ScalePage();content.ResumeLayout(false);
    }
    void LocationPage(){
      Heading("安装位置","选择使用 ToZ 的用户和程序安装目录。");
      current=new ChoiceCard{Text="仅为当前用户安装",Note="推荐 · 不需要管理员权限",Bounds=new Rectangle(40,190,PageWidth-80,90),Anchor=AnchorStyles.Top|AnchorStyles.Left|AnchorStyles.Right};all=new ChoiceCard{Text="为这台电脑的所有用户安装",Note="需要 Windows 管理员授权",Bounds=new Rectangle(40,292,PageWidth-80,90),Anchor=current.Anchor};content.Controls.Add(current);content.Controls.Add(all);current.Checked=!allUsers;all.Checked=allUsers;current.CheckedChanged+=(s,e)=>{if(current.Checked)SwitchScope(false);};all.CheckedChanged+=(s,e)=>{if(all.Checked)SwitchScope(true);};
      var pathLabel=Copy("安装位置",404,24);pathLabel.ForeColor=Palette.Ink;var box=new SoftPanel{Bounds=new Rectangle(40,434,PageWidth-80,50),Anchor=current.Anchor};content.Controls.Add(box);pathInput=new TextBox{Text=directory,BorderStyle=BorderStyle.None,BackColor=box.BackColor,ForeColor=Palette.Ink,Font=smallFont,Bounds=new Rectangle(14,16,box.Width-114,24),Anchor=AnchorStyles.Top|AnchorStyles.Left|AnchorStyles.Right,AccessibleName="安装位置",MaxLength=220};box.Controls.Add(pathInput);var browse=new SoftButton{Text="浏览…",Bounds=new Rectangle(box.Width-92,6,84,38),Anchor=AnchorStyles.Top|AnchorStyles.Right};browse.Click+=(s,e)=>{using(var picker=new FolderBrowserDialog{Description="选择 ToZ 程序安装目录",SelectedPath=pathInput.Text})if(picker.ShowDialog(this)==DialogResult.OK)pathInput.Text=picker.SelectedPath;};box.Controls.Add(browse);Copy("程序与任务分开保存。升级或更换安装位置，\n不会清空当前账户的任务。",510,64);
    }
    void SwitchScope(bool value){if(pathInput==null)return;if(allUsers)machinePath=pathInput.Text;else currentPath=pathInput.Text;allUsers=value;directory=allUsers?machinePath:currentPath;pathInput.Text=directory;}
    HabitCard Habit(string title,string note,int y,bool check){var card=new HabitCard{Text=title,Note=note,Checked=check,Bounds=new Rectangle(40,y,PageWidth-80,94),Anchor=AnchorStyles.Top|AnchorStyles.Left|AnchorStyles.Right};content.Controls.Add(card);return card;}
    void HabitsPage(){Heading("使用习惯","选择快捷方式和登录后的启动方式。");desktopChoice=Habit("创建桌面快捷方式","从桌面，随时打开工作台。",190,desktop);menuChoice=Habit("添加到开始菜单","使用 Windows 搜索快速找到 ToZ。",296,startMenu);startupChoice=Habit("登录 Windows 后自动启动","默认关闭，仅为当前 Windows 账户设置。",402,autoStart);}
    void ReadyPage(){Heading("准备就绪","确认下面的选择，然后开始安装。\n已有任务与历史会保留。");var card=new SoftPanel{Bounds=new Rectangle(40,190,PageWidth-80,290),Anchor=AnchorStyles.Top|AnchorStyles.Left|AnchorStyles.Right};content.Controls.Add(card);AddLabel(card,"安装范围",new Rectangle(18,18,550,24),smallFont,Palette.Muted);AddLabel(card,allUsers?"这台电脑的所有用户 · 需要管理员授权":"仅当前用户 · 无需管理员权限",new Rectangle(18,52,card.Width-36,32),bodyFont,Palette.Ink);AddLabel(card,"程序位置",new Rectangle(18,108,550,24),smallFont,Palette.Muted);AddLabel(card,directory,new Rectangle(18,142,card.Width-36,64),bodyFont,Palette.Ink);AddLabel(card,(desktop?"✓":"−")+" 桌面快捷方式    "+(startMenu?"✓":"−")+" 开始菜单    "+(autoStart?"✓":"−")+" 登录后启动",new Rectangle(18,230,card.Width-36,40),smallFont,Palette.Muted);Copy("任务保存在当前账户的独立数据目录。\n升级、更换程序目录或卸载，默认保留任务与备份。",510,66);}
    void FinishPage(){Heading("安装完成","ToZ 已安装到这台电脑。");launch=Habit("现在启动 ToZ","完成安装后打开工作台。",178,true);Copy("无需登录，离线就能使用。\n从托盘或菜单可以随时唤回桌面浮窗。\n关闭主窗口默认收至托盘。",292,96);}
    void SavePage(){if(step==0){directory=InstallEngine.ValidatePath(pathInput.Text);allUsers=all.Checked;if(allUsers)machinePath=directory;else currentPath=directory;}if(step==1){desktop=desktopChoice.Checked;startMenu=menuChoice.Checked;autoStart=startupChoice.Checked;}}
    async Task Next(){try{if(step<2){SavePage();ShowStep(step+1);return;}if(step==3){if(complete&&launch.Checked){string app=Path.Combine(directory,"ToZ.exe");Process.Start(new ProcessStartInfo(app){UseShellExecute=true,WorkingDirectory=directory});}Close();return;}await Install();}catch(Exception error){MessageBox.Show(this,error.Message,"ToZ 安装",MessageBoxButtons.OK,MessageBoxIcon.Information);}}
    void ShowProgressPage(){
      content.SuspendLayout();foreach(Control control in content.Controls.Cast<Control>().ToArray())control.Dispose();content.Controls.Clear();content.AutoScrollPosition=Point.Empty;
      Heading("正在安装 ToZ","请等待安装完成。");
      installProgress=new QuietProgress{Bounds=new Rectangle(40,178,PageWidth-80,7),Anchor=AnchorStyles.Top|AnchorStyles.Left|AnchorStyles.Right};content.Controls.Add(installProgress);
      progressCaption=new ProgressCaption{Font=smallFont,Bounds=new Rectangle(40,202,PageWidth-80,28),Anchor=AnchorStyles.Top|AnchorStyles.Left|AnchorStyles.Right};content.Controls.Add(progressCaption);
      Copy("程序与任务分开保存，安装不会清空已有任务。",254,42);
      stepOne.Text="✓   安装位置";stepTwo.Text="✓   使用习惯";stepOne.ForeColor=stepTwo.ForeColor=Color.FromArgb(148,183,160);stepThree.Text="❸   准备就绪";
      closeButton.Enabled=false;next.Visible=back.Visible=cancel.Visible=false;status.Text="正在安装…";ScalePage();content.ResumeLayout(false);
    }
    void SetProgress(int percent,string message){installProgress.Value=percent;progressCaption.Percent=percent;progressCaption.Message=message;progressCaption.Invalidate();}
    async Task Install(){
#if UI_PREVIEW
      await Task.Yield();throw new InvalidOperationException("界面验收程序不能执行安装。");
#else
      busy=true;next.Enabled=false;back.Enabled=false;cancel.Enabled=false;ShowProgressPage();var reporter=new Progress<SetupProgress>(value=>{if(busy&&installProgress!=null&&!installProgress.IsDisposed)SetProgress(value.Percent,value.Message);});
      try{int code=await Task.Run(()=>InstallEngine.Run(allUsers,directory,desktop,startMenu,reporter));if(code!=0)throw new InvalidOperationException(code==1223?"已取消管理员授权，可重试或返回选择仅为当前用户安装。":"安装未完成（代码 "+code+"）。可返回检查安装目录后重试。");if(!File.Exists(Path.Combine(directory,"ToZ.exe")))throw new IOException("安装引擎未能写入 ToZ，请检查安装目录的访问权限。");SetProgress(95,"正在保存使用习惯");complete=true;try{InstallEngine.SetStartup(autoStart,Path.Combine(directory,"ToZ.exe"));}catch(Exception error){notice="安装完成；启动项未保存："+error.Message;}SetProgress(100,"安装完成");await Task.Delay(120);ShowStep(3);}
      catch(Win32Exception error){ShowStep(2);if(error.NativeErrorCode!=1223)throw;status.Text="已取消管理员授权，可重试或返回选择当前用户安装。";}
      catch{ShowStep(2);throw;}
      finally{busy=false;closeButton.Enabled=true;next.Enabled=true;back.Enabled=true;cancel.Enabled=true;next.Visible=true;back.Visible=step>0&&step<3;cancel.Visible=step!=3;}
#endif
    }
#if UI_PREVIEW
    internal async void Review(string output){try{Directory.CreateDirectory(output);await Task.Delay(150);CheckSurfaces(this);SaveScreenshot(output,"01-location.png");pathInput.Text=@"C:\Apps\ToZ 界面验收";await Next();desktopChoice.Checked=false;await Next();if(directory!=@"C:\Apps\ToZ 界面验收"||desktop||!startMenu||autoStart)throw new Exception("导航没有保留目录与安装习惯");SaveScreenshot(output,"03-ready.png");ShowStep(1);if(desktopChoice.Checked)throw new Exception("返回后快捷方式选项丢失");CheckSurfaces(this);desktopChoice.Checked=true;menuChoice.Checked=false;startupChoice.Checked=true;CheckSurfaces(this);SaveScreenshot(output,"02-habits.png");desktopChoice.Checked=false;menuChoice.Checked=true;startupChoice.Checked=false;ShowStep(0);all.Checked=true;CheckSurfaces(this);if(!allUsers||pathInput.Text!=machinePath)throw new Exception("所有用户范围没有更新路径");current.Checked=true;if(pathInput.Text!=@"C:\Apps\ToZ 界面验收")throw new Exception("切换范围没有保留目录");ShowStep(2);ShowProgressPage();SetProgress(40,"正在安装程序");SaveScreenshot(output,"05-progress.png");foreach(int value in new[]{0,40,100}){SetProgress(value,"检查进度");using(var bitmap=new Bitmap(installProgress.Width,installProgress.Height)){installProgress.DrawToBitmap(bitmap,installProgress.ClientRectangle);int x=(int)(bitmap.Width*.7),y=bitmap.Height/2;Color expected=value==100?Color.FromArgb(111,203,166):Color.FromArgb(66,60,78);if(bitmap.GetPixel(x,y).ToArgb()!=expected.ToArgb()||progressCaption.Percent!=value)throw new Exception("进度条绘制或百分比错误");}}ShowStep(3);next.Visible=true;CheckSurfaces(this);SaveScreenshot(output,"04-finish.png");if(!InstallEngine.Arguments(true,@"C:\Apps\ToZ 空格",false,true).EndsWith(@"/D=C:\Apps\ToZ 空格"))throw new Exception("安装引擎参数错误");foreach(var invalid in new[]{@"C:\",@"relative\ToZ",@"\\server\ToZ","C:\\Apps\\\"bad"}){bool refused=false;try{InstallEngine.ValidatePath(invalid);}catch(ArgumentException){refused=true;}if(!refused)throw new Exception("未拒绝无效目录");}File.WriteAllText(Path.Combine(output,"result.txt"),"PASS: location/habits/ready/finish; navigation persistence; current/all-user paths; Unicode and spaces; backend flags; invalid paths; custom progress 0/40/100%; control background pixels in checked/unchecked and enabled/disabled states. No real installation, elevation or registry writes.");Close();}catch(Exception e){File.WriteAllText(Path.Combine(output,"result.txt"),"FAIL: "+e);Environment.Exit(1);}}
    void CheckSurfaces(Control parent){foreach(Control control in parent.Controls){
      if(control is SoftButton||control is ChoiceCard||control is HabitCard){
        bool enabled=control.Enabled;
        foreach(bool state in new[]{true,false}){control.Enabled=state;control.Refresh();using(var bitmap=new Bitmap(control.Width,control.Height)){
          control.DrawToBitmap(bitmap,control.ClientRectangle);
          using(var background=new Bitmap(control.Width,control.Height)){
            using(var g=Graphics.FromImage(background))Palette.ClearSurface(g,control);
            foreach(var point in new[]{new Point(0,0),new Point(control.Width-1,0),new Point(0,control.Height-1),new Point(control.Width-1,control.Height-1)})
              if(bitmap.GetPixel(point.X,point.Y)!=background.GetPixel(point.X,point.Y))throw new Exception("控件圆角背景异常："+control.Text);
            int x=control.Width/2,y=control.Height-12;
            if(bitmap.GetPixel(x,y).GetBrightness()<=background.GetPixel(x,y).GetBrightness())throw new Exception("控件卡片底色异常："+control.Text);
          }
        }}control.Enabled=enabled;
      }CheckSurfaces(control);
    }}
    void SaveScreenshot(string output,string name){using(var image=new Bitmap(Width,Height)){DrawToBitmap(image,new Rectangle(0,0,Width,Height));image.Save(Path.Combine(output,name),System.Drawing.Imaging.ImageFormat.Png);}}
#endif
  }
  static class Program {
    [STAThread]static int Main(string[] args){Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
#if UI_PREVIEW
      if(args.Length!=1)throw new ArgumentException("界面检查必须指定隔离输出目录");var form=new InstallerForm();form.Shown+=(s,e)=>form.Review(args[0]);Application.Run(form);return 0;
#else
      if(args.Any(a=>a.Equals("/S",StringComparison.OrdinalIgnoreCase))){try{bool all=args.Any(a=>a.Equals("/allusers",StringComparison.OrdinalIgnoreCase));string raw=Environment.CommandLine;int index=raw.LastIndexOf(" /D=",StringComparison.OrdinalIgnoreCase);string directory=index>=0?raw.Substring(index+4).Trim('"'):InstallEngine.Existing(all)??Path.Combine(all?Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles):Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs"),"ToZ");bool desktop=!args.Any(a=>a.Equals("/DESKTOP=0",StringComparison.OrdinalIgnoreCase)),menu=!args.Any(a=>a.Equals("/STARTMENU=0",StringComparison.OrdinalIgnoreCase)),startup=args.Any(a=>a.Equals("/AUTOSTART=1",StringComparison.OrdinalIgnoreCase))||(!args.Any(a=>a.Equals("/AUTOSTART=0",StringComparison.OrdinalIgnoreCase))&&InstallEngine.Startup());int code=InstallEngine.Run(all,directory,desktop,menu);if(code==0)InstallEngine.SetStartup(startup,Path.Combine(directory,"ToZ.exe"));return code;}catch(Win32Exception error){return error.NativeErrorCode;}catch{return 2;}}
      Application.Run(new InstallerForm());return 0;
#endif
    }
  }
}
