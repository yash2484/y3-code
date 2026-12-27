// Shows the "Needs you" card for T3 Code. Runs only while T3 Code keeps talking to it.
// Settings arrive in the environment, so the key never shows up on a command line:
//   T3_CARD_PORT, T3_CARD_KEY (32+ characters), T3_CARD_ORIGIN (the only page allowed to call).
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Threading;

static class Program {
  const int IdleSeconds = 20, PollSeconds = 8, MaxBody = 64 * 1024;
  static string key, origin;
  static TcpListener listener;
  static Dispatcher ui;
  static long lastSeen;
  static int polling;
  static readonly Queue<string> events = new Queue<string>();
  static readonly object gate = new object();

  [STAThread]
  static int Main() {
    int port;
    key = Environment.GetEnvironmentVariable("T3_CARD_KEY") ?? "";
    origin = Environment.GetEnvironmentVariable("T3_CARD_ORIGIN") ?? "";
    if (!int.TryParse(Environment.GetEnvironmentVariable("T3_CARD_PORT"), out port) || key.Length < 32 || origin == "") return 2;
    // A plain loopback socket. Windows' own HttpListener opens the port on every network address.
    listener = new TcpListener(IPAddress.Loopback, port) { ExclusiveAddressUse = true };
    try { listener.Start(8); } catch (SocketException) { return 3; }
    RenderOptions.ProcessRenderMode = RenderMode.SoftwareOnly; // a small still card needs no graphics memory
    var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
    ui = app.Dispatcher;
    Seen();
    new Thread(Accept) { IsBackground = true }.Start();
    var watch = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
    watch.Tick += delegate {
      double quiet = new TimeSpan(DateTime.UtcNow.Ticks - Interlocked.Read(ref lastSeen)).TotalSeconds;
      if (quiet > IdleSeconds) app.Shutdown();
      // Nobody is listening for the answer (T3 Code closed or reloaded), so do not offer buttons.
      else if (quiet > 4 && Volatile.Read(ref polling) == 0) Card.Show(null);
      else Card.Tick();
    };
    watch.Start();
    app.Run();
    listener.Stop();
    return 0;
  }
  static void Seen() { Interlocked.Exchange(ref lastSeen, DateTime.UtcNow.Ticks); }
  static void Accept() {
    while (true) {
      TcpClient client;
      try { client = listener.AcceptTcpClient(); } catch { return; }
      ThreadPool.QueueUserWorkItem(delegate {
        using (client) try {
          client.ReceiveTimeout = client.SendTimeout = 5000;
          Handle(client.GetStream());
        } catch { }
      });
    }
  }
  static string ReadLine(Stream s, ref int budget) {
    var line = new StringBuilder(); int b;
    while ((b = s.ReadByte()) != '\n') {
      if (b < 0 || --budget < 0) throw new InvalidDataException();
      if (b != '\r') line.Append((char)b);
    }
    return line.ToString();
  }
  static bool SameKey(string given) {
    if (given == null || given.Length != key.Length) return false;
    int diff = 0;
    for (int i = 0; i < key.Length; i++) diff |= given[i] ^ key[i];
    return diff == 0;
  }
  // One request per connection.
  static void Reply(Stream s, int status, string body, bool allowed) {
    var bytes = Encoding.UTF8.GetBytes(body);
    var head = "HTTP/1.1 " + status + " .\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: " + bytes.Length + "\r\n";
    if (allowed) head += "Access-Control-Allow-Origin: " + origin + "\r\nAccess-Control-Allow-Headers: x-card-key, content-type\r\nAccess-Control-Allow-Methods: GET, POST\r\nAccess-Control-Allow-Private-Network: true\r\n";
    var top = Encoding.ASCII.GetBytes(head + "\r\n");
    s.Write(top, 0, top.Length); s.Write(bytes, 0, bytes.Length); s.Flush();
  }
  static void Handle(Stream s) {
    int budget = 16 * 1024, length = 0;
    string from = null, given = null, line;
    var first = ReadLine(s, ref budget).Split(' ');
    while ((line = ReadLine(s, ref budget)) != "") {
      int colon = line.IndexOf(':'); if (colon < 0) continue;
      string name = line.Substring(0, colon).ToLowerInvariant(), value = line.Substring(colon + 1).Trim();
      if (name == "origin") from = value;
      else if (name == "x-card-key") given = value;
      else if (name == "content-length" && (!int.TryParse(value, out length) || length < 0)) throw new InvalidDataException();
    }
    if (length > MaxBody) { Reply(s, 413, "{}", false); return; }
    var body = new byte[length];
    for (int n = 0; n < length;) { int got = s.Read(body, n, length - n); if (got <= 0) return; n += got; }
    if (from != origin) { Reply(s, 403, "{}", false); return; }
    if (first[0] == "OPTIONS") { Reply(s, 200, "{}", true); return; }
    if (!SameKey(given)) { Reply(s, 401, "{}", true); return; }
    Seen();
    string route = first[0] + " " + (first.Length > 1 ? first[1] : "");
    if (route == "GET /events") {
      string found = null;
      Interlocked.Increment(ref polling);
      try {
        lock (gate) {
          if (events.Count == 0) Monitor.Wait(gate, TimeSpan.FromSeconds(PollSeconds));
          if (events.Count > 0) found = events.Dequeue();
        }
        Seen();
        Reply(s, 200, found ?? "null", true);
      } finally { Interlocked.Decrement(ref polling); }
    } else if (route == "POST /card") {
      var card = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(body));
      ui.Invoke(new Action(delegate { Card.Show(card); }));
      Reply(s, 200, "{}", true);
    } else if (route == "POST /quit") {
      Reply(s, 200, "{}", true);
      ui.BeginInvoke(new Action(delegate { Application.Current.Shutdown(); }));
    } else Reply(s, 404, "{}", true);
  }
  public static void Send(string card, string action, string text) {
    lock (gate) {
      events.Enqueue(new JavaScriptSerializer().Serialize(new { card = card, action = action, text = text }));
      Monitor.PulseAll(gate);
    }
  }
}

static class Card {
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h, int i, int v);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int process);
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
  const int NoActivate = 0x08000000, ToolWindow = 0x80;
  static Window window;
  static string id;
  static double at;
  static DateTime shown;
  static bool typing;
  static IntPtr typedFrom;
  static Dictionary<string, object> held;
  // The test sets a longer guard, because its own clicks are slow.
  static readonly int guardMs = Guard();
  static int Guard() { int ms; return int.TryParse(Environment.GetEnvironmentVariable("T3_CARD_GUARD_MS"), out ms) && ms > 500 ? ms : 500; }
  static string S(IDictionary<string, object> d, string k) { object v; return d != null && d.TryGetValue(k, out v) ? v as string : null; }
  static bool Flag(IDictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v is bool && (bool)v; }
  static Dictionary<string, object> Map(IDictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) ? v as Dictionary<string, object> : null; }
  static T Get<T>(string name) where T : class { return (T)window.FindName(name); }
  static void Text(string name, string value) {
    var t = Get<TextBlock>(name); t.Text = value ?? ""; t.Visibility = string.IsNullOrEmpty(value) ? Visibility.Collapsed : Visibility.Visible;
  }
  // A click already on its way when the card appears must not answer it.
  static bool TooSoon() { return (DateTime.UtcNow - shown).TotalMilliseconds < guardMs; }
  static void Act(string action, string text = null) {
    if (TooSoon()) return;
    if (action == "open") AllowSetForegroundWindow(-1); // lets T3 Code come to the front
    Program.Send(id, action, text); Close();
  }
  static void Close() {
    if (window == null) return;
    var back = typing ? typedFrom : IntPtr.Zero;
    typing = false;
    window.Close(); window = null;
    if (back != IntPtr.Zero) SetForegroundWindow(back);
  }
  // Colours come from T3 Code's theme. Anything that is not a plain colour keeps the default.
  static void Paint(Dictionary<string, object> colors) {
    foreach (var name in new[] { "status", "bg", "fg", "muted", "line", "box", "primary", "onPrimary" }) {
      var value = S(colors, name);
      if (value == null || !System.Text.RegularExpressions.Regex.IsMatch(value, "^#[0-9a-f]{6}$")) continue;
      window.Resources[name] = Solid((Color)ColorConverter.ConvertFromString(value));
    }
    var fg = ((SolidColorBrush)window.Resources["fg"]).Color;
    window.Resources["hover"] = Solid(Color.FromArgb(0x1C, fg.R, fg.G, fg.B));
  }
  static Brush Solid(Color c) { var b = new SolidColorBrush(c); b.Freeze(); return b; }
  static void Place(Dictionary<string, object> card) {
    var position = S(card, "position");
    Text("Position", position);
    Get<Panel>("Pager").Visibility = position == null ? Visibility.Collapsed : Visibility.Visible;
  }
  // Presenting, or in an exclusive full-screen game: the card waits, so nothing private is shown.
  static bool Busy() { int state; return SHQueryUserNotificationState(out state) == 0 && (state == 3 || state == 4); }
  public static void Tick() {
    if (held != null) { if (!Busy()) Show(held); }
    else if (window != null) {
      if (Busy() && !typing) { var card = current; Close(); held = card; }
      else Age();
    }
  }
  static Dictionary<string, object> current;
  static void Age() {
    var minutes = at <= 0 ? 0 : (DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMinutes - at / 60000;
    Text("Age", minutes < 1 ? null : minutes < 60 ? (int)minutes + "m" : minutes < 1440 ? (int)(minutes / 60) + "h" : (int)(minutes / 1440) + "d");
  }

  // A null card hides the one on screen. The same card again only moves its "1 / 3".
  public static void Show(Dictionary<string, object> card) {
    held = null;
    if (card == null) { Close(); return; }
    if (Busy()) { if (!typing) { Close(); held = card; } return; }
    if (window != null && id == S(card, "id")) { current = card; Place(card); return; }
    Close();
    current = card; id = S(card, "id");
    object when; at = card.TryGetValue("at", out when) && when != null ? Convert.ToDouble(when) : 0;
    window = (Window)XamlReader.Parse(Xaml);
    Paint(Map(card, "colors"));
    var words = Map(card, "words");
    Text("Status", S(card, "status")); Text("Who", S(card, "who"));
    Text("Ask", S(card, "ask")); Text("Did", S(card, "did")); Text("Note", S(card, "note"));
    Get<TextBlock>("Code").Text = S(card, "code") ?? "";
    if (string.IsNullOrEmpty(S(card, "code"))) Get<Border>("CodeBox").Visibility = Visibility.Collapsed;
    AutomationProperties.SetName(window, S(card, "status") + ": " + S(card, "ask"));
    var main = Get<Grid>("Actions"); var extra = Get<Grid>("Extra"); var options = Get<StackPanel>("Options");
    foreach (Dictionary<string, object> a in (IEnumerable)card["actions"]) {
      var name = S(a, "id"); var kind = S(a, "kind"); var label = S(a, "label");
      var b = new Button { Style = (Style)window.FindResource(kind == "primary" ? "Primary" : "Plain") };
      var text = new TextBlock { Text = label, TextWrapping = TextWrapping.Wrap };
      AutomationProperties.SetName(b, label);
      b.Content = text;
      b.Click += delegate { Act(name); };
      if (kind == "option") {
        var both = new StackPanel(); b.Content = both; both.Children.Add(text);
        if (!string.IsNullOrEmpty(S(a, "detail"))) {
          var detail = new TextBlock { Text = S(a, "detail"), TextWrapping = TextWrapping.Wrap, FontSize = 12, MaxHeight = 34, TextTrimming = TextTrimming.CharacterEllipsis };
          detail.SetResourceReference(TextBlock.ForegroundProperty, "muted"); both.Children.Add(detail);
        }
        b.HorizontalContentAlignment = HorizontalAlignment.Left; b.Margin = new Thickness(0, 0, 0, 6);
        options.Children.Add(b);
      } else AddColumn(kind == "more" ? extra : main, b, new GridLength(kind == "more" ? label.Length + 8 : 1, GridUnitType.Star));
    }
    if (extra.Children.Count > 0) {
      var more = new Button { Content = "\u2022\u2022\u2022", Width = 36, Style = (Style)window.FindResource("Plain") };
      AutomationProperties.SetName(more, S(words, "more"));
      more.Click += delegate { extra.Visibility = extra.IsVisible ? Visibility.Collapsed : Visibility.Visible; };
      AddColumn(main, more, GridLength.Auto);
    }
    if (main.Children.Count == 0) main.Visibility = Visibility.Collapsed;
    if (options.Children.Count == 0) options.Visibility = Visibility.Collapsed;
    if (Flag(card, "typed")) Typed(words); else Get<Grid>("Own").Visibility = Visibility.Collapsed;
    var did = Get<ScrollViewer>("DidBox"); var toggle = Get<Button>("Toggle");
    toggle.Content = S(words, "did");
    if (string.IsNullOrEmpty(S(card, "did"))) toggle.Visibility = Visibility.Collapsed;
    toggle.Click += delegate {
      did.Visibility = did.IsVisible ? Visibility.Collapsed : Visibility.Visible;
      toggle.Content = S(words, did.IsVisible ? "hideDid" : "did");
    };
    Wire("Open", "open", null); Get<Button>("Open").Content = S(words, "open");
    Wire("Later", "later", S(words, "later")); Wire("Dismiss", "dismiss", S(words, "dismiss"));
    // Paging answers nothing, so it needs no guard and the card stays until the next one arrives.
    foreach (var step in new[] { "previous", "next" }) {
      var to = step; var b = Get<Button>(to == "next" ? "Next" : "Previous");
      Name(b, S(words, to));
      b.Click += delegate { Program.Send(id, to, null); };
    }
    Place(card); Age();
    window.SourceInitialized += delegate {
      var h = new WindowInteropHelper(window).Handle;
      SetWindowLong(h, -20, GetWindowLong(h, -20) | NoActivate | ToolWindow); // never takes the keyboard, not in Alt+Tab
      HwndSource.FromHwnd(h).AddHook(KeepFocus);
    };
    var area = SystemParameters.WorkArea;
    window.MaxHeight = area.Height; Get<ScrollViewer>("Body").MaxHeight = Math.Max(160, area.Height - 300);
    window.Left = area.Right - window.Width; window.Top = area.Top;
    shown = DateTime.UtcNow;
    window.Show();
  }
  static void Name(Button b, string name) { AutomationProperties.SetName(b, name ?? ""); b.ToolTip = name; }
  static void Wire(string button, string action, string name) {
    var b = Get<Button>(button);
    if (name != null) Name(b, name);
    b.Click += delegate { Act(action); };
  }
  // The answer box is the one part that needs the keyboard, and takes it only when clicked.
  static void Typed(Dictionary<string, object> words) {
    var box = Get<TextBox>("Answer"); var send = Get<Button>("SendAnswer"); var hint = Get<TextBlock>("Hint");
    hint.Text = S(words, "answer"); send.Content = S(words, "send");
    AutomationProperties.SetName(box, S(words, "answer"));
    send.IsEnabled = false;
    Action submit = delegate { var text = box.Text.Trim(); if (text != "") Act("answer", text); };
    box.TextChanged += delegate { hint.Visibility = box.Text == "" ? Visibility.Visible : Visibility.Collapsed; send.IsEnabled = box.Text.Trim() != ""; };
    box.PreviewMouseLeftButtonDown += delegate {
      if (typing) return;
      var h = new WindowInteropHelper(window).Handle;
      typedFrom = GetForegroundWindow(); typing = true;
      SetWindowLong(h, -20, GetWindowLong(h, -20) & ~NoActivate);
      window.Activate(); box.Focus();
    };
    box.PreviewKeyDown += (o, e) => {
      if (e.Key == Key.Enter) { e.Handled = true; submit(); }
      else if (e.Key == Key.Escape) {
        e.Handled = true; typing = false;
        var h = new WindowInteropHelper(window).Handle;
        SetWindowLong(h, -20, GetWindowLong(h, -20) | NoActivate);
        Keyboard.ClearFocus(); SetForegroundWindow(typedFrom);
      }
    };
    send.Click += delegate { submit(); };
  }
  // Answers WM_MOUSEACTIVATE with MA_NOACTIVATE: a click works without bringing the card forward.
  static IntPtr KeepFocus(IntPtr h, int message, IntPtr w, IntPtr l, ref bool handled) {
    if (message != 0x21 || typing) return IntPtr.Zero;
    handled = true; return new IntPtr(3);
  }
  static void AddColumn(Grid g, Button b, GridLength width) {
    if (g.Children.Count > 0) b.Margin = new Thickness(8, 0, 0, 0);
    Grid.SetColumn(b, g.ColumnDefinitions.Count);
    g.ColumnDefinitions.Add(new ColumnDefinition { Width = width });
    g.Children.Add(b);
  }

  const string Xaml = @"
<Window xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'
 Title='T3 Code needs you' Width='388' SizeToContent='Height' WindowStyle='None' AllowsTransparency='True' Background='Transparent'
 Topmost='True' ShowActivated='False' ShowInTaskbar='False' ResizeMode='NoResize' FontFamily='Segoe UI' FontSize='13'
 UseLayoutRounding='True' TextOptions.TextFormattingMode='Display'>
 <Window.Resources>
  <SolidColorBrush x:Key='status' Color='#F5B21A'/>
  <SolidColorBrush x:Key='bg' Color='#141415'/>
  <SolidColorBrush x:Key='fg' Color='#F2F2F3'/>
  <SolidColorBrush x:Key='muted' Color='#A0A0A6'/>
  <SolidColorBrush x:Key='line' Color='#333336'/>
  <SolidColorBrush x:Key='box' Color='#232325'/>
  <SolidColorBrush x:Key='primary' Color='#336BF5'/>
  <SolidColorBrush x:Key='onPrimary' Color='#FFFFFF'/>
  <SolidColorBrush x:Key='hover' Color='#1CFFFFFF'/>
  <Style x:Key='Base' TargetType='Button'>
   <Setter Property='Focusable' Value='False'/><Setter Property='Foreground' Value='{DynamicResource fg}'/><Setter Property='Background' Value='Transparent'/><Setter Property='BorderBrush' Value='{DynamicResource line}'/>
   <Setter Property='MinHeight' Value='34'/><Setter Property='Padding' Value='10,5'/><Setter Property='Cursor' Value='Hand'/>
   <Setter Property='Template'><Setter.Value><ControlTemplate TargetType='Button'>
    <Border x:Name='B' CornerRadius='8' BorderThickness='1' Background='{TemplateBinding Background}' BorderBrush='{TemplateBinding BorderBrush}'>
     <Border x:Name='H' CornerRadius='7' Padding='{TemplateBinding Padding}' Background='Transparent'><ContentPresenter HorizontalAlignment='{TemplateBinding HorizontalContentAlignment}' VerticalAlignment='Center'/></Border></Border>
    <ControlTemplate.Triggers><Trigger Property='IsMouseOver' Value='True'><Setter TargetName='H' Property='Background' Value='{DynamicResource hover}'/></Trigger><Trigger Property='IsEnabled' Value='False'><Setter Property='Opacity' Value='0.5'/></Trigger></ControlTemplate.Triggers>
   </ControlTemplate></Setter.Value></Setter>
  </Style>
  <Style x:Key='Plain' TargetType='Button' BasedOn='{StaticResource Base}'/>
  <Style x:Key='Primary' TargetType='Button' BasedOn='{StaticResource Base}'><Setter Property='Background' Value='{DynamicResource primary}'/><Setter Property='BorderBrush' Value='{DynamicResource primary}'/><Setter Property='Foreground' Value='{DynamicResource onPrimary}'/><Setter Property='FontWeight' Value='SemiBold'/></Style>
  <Style x:Key='Quiet' TargetType='Button' BasedOn='{StaticResource Base}'><Setter Property='BorderBrush' Value='Transparent'/><Setter Property='Foreground' Value='{DynamicResource muted}'/><Setter Property='MinHeight' Value='28'/><Setter Property='Padding' Value='8,3'/></Style>
 </Window.Resources>
 <Border Margin='16,14,16,22' CornerRadius='12' Background='{DynamicResource bg}' BorderBrush='{DynamicResource line}' BorderThickness='1'>
  <Border.Effect><DropShadowEffect BlurRadius='18' ShadowDepth='5' Direction='270' Opacity='0.45'/></Border.Effect>
  <StackPanel TextElement.Foreground='{DynamicResource fg}'>
   <DockPanel Margin='14,8,6,0'>
    <Button x:Name='Dismiss' DockPanel.Dock='Right' Width='28' Padding='0' Style='{StaticResource Quiet}'><Path Data='M1,1 L10,10 M10,1 L1,10' Stroke='{DynamicResource muted}' StrokeThickness='1.5'/></Button>
    <Button x:Name='Later' DockPanel.Dock='Right' Width='28' Padding='0' Style='{StaticResource Quiet}'><Path Data='M7,1 A6,6 0 1 1 6.99,1 M7,3.500 L7,7 L9.500,8.500' Stroke='{DynamicResource muted}' StrokeThickness='1.4'/></Button>
    <StackPanel x:Name='Pager' DockPanel.Dock='Right' Orientation='Horizontal'>
     <Button x:Name='Previous' Width='24' Padding='0' Style='{StaticResource Quiet}'><Path Data='M6,1 L1,6 L6,11' Stroke='{DynamicResource muted}' StrokeThickness='1.5'/></Button>
     <TextBlock x:Name='Position' Foreground='{DynamicResource muted}' FontSize='12' VerticalAlignment='Center'/>
     <Button x:Name='Next' Width='24' Padding='0' Style='{StaticResource Quiet}'><Path Data='M1,1 L6,6 L1,11' Stroke='{DynamicResource muted}' StrokeThickness='1.5'/></Button>
    </StackPanel>
    <TextBlock x:Name='Status' Foreground='{DynamicResource status}' FontSize='12' FontWeight='SemiBold' VerticalAlignment='Center'/>
    <TextBlock x:Name='Age' Margin='8,0,0,0' Foreground='{DynamicResource muted}' FontSize='12' VerticalAlignment='Center'/>
   </DockPanel>
   <ScrollViewer x:Name='Body' Focusable='False' VerticalScrollBarVisibility='Auto'><StackPanel Margin='14,2,14,14'>
    <TextBlock x:Name='Who' Foreground='{DynamicResource muted}' FontSize='12' TextTrimming='CharacterEllipsis'/>
    <TextBlock x:Name='Ask' FontSize='14' FontWeight='SemiBold' Margin='0,2,0,0' TextWrapping='Wrap'/>
    <Border x:Name='CodeBox' Margin='0,10,0,0' CornerRadius='8' Background='{DynamicResource box}'><ScrollViewer Focusable='False' MaxHeight='110' VerticalScrollBarVisibility='Auto' Padding='11,8'><TextBlock x:Name='Code' FontFamily='Consolas' FontSize='12.500' TextWrapping='Wrap'/></ScrollViewer></Border>
    <TextBlock x:Name='Note' Foreground='{DynamicResource muted}' FontSize='12' Margin='0,8,0,0' TextWrapping='Wrap'/>
    <StackPanel x:Name='Options' Margin='0,12,0,0'/>
    <Grid x:Name='Own' Margin='0,6,0,0'><Grid.ColumnDefinitions><ColumnDefinition/><ColumnDefinition Width='Auto'/></Grid.ColumnDefinitions>
     <Border CornerRadius='8' BorderThickness='1' BorderBrush='{DynamicResource line}' Background='{DynamicResource box}'><Grid>
      <TextBlock x:Name='Hint' Foreground='{DynamicResource muted}' Margin='11,0' VerticalAlignment='Center' IsHitTestVisible='False'/>
      <TextBox x:Name='Answer' MaxLength='4000' MinHeight='34' MaxHeight='90' Padding='8,7' TextWrapping='Wrap' Background='Transparent' BorderThickness='0' Foreground='{DynamicResource fg}' CaretBrush='{DynamicResource fg}'/></Grid></Border>
     <Button x:Name='SendAnswer' Grid.Column='1' Margin='8,0,0,0' Style='{StaticResource Plain}'/></Grid>
    <Grid x:Name='Actions' Margin='0,12,0,0'/><Grid x:Name='Extra' Margin='0,8,0,0' Visibility='Collapsed'/>
   </StackPanel></ScrollViewer>
   <Border BorderBrush='{DynamicResource line}' BorderThickness='0,1,0,0'><DockPanel LastChildFill='False' Margin='6,4'>
    <Button x:Name='Toggle' Style='{StaticResource Quiet}'/><Button x:Name='Open' DockPanel.Dock='Right' Style='{StaticResource Quiet}'/></DockPanel></Border>
   <ScrollViewer Focusable='False' x:Name='DidBox' Visibility='Collapsed' MaxHeight='130' VerticalScrollBarVisibility='Auto' Padding='14,2,14,12'><TextBlock x:Name='Did' TextWrapping='Wrap' LineHeight='19'/></ScrollViewer>
  </StackPanel>
 </Border>
</Window>";
}
