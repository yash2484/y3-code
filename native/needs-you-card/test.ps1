# Checks NeedsYou.exe on this screen. Captures only the card's own window.
param([Parameter(Mandatory)][string]$Exe,[string]$Shots)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Drawing,System.Windows.Forms
Add-Type -ReferencedAssemblies System.Drawing @'
using System;using System.Runtime.InteropServices;
public static class W{
[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")]public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
[DllImport("user32.dll")]public static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
[DllImport("user32.dll")]public static extern int GetWindowLong(IntPtr h,int i);
[StructLayout(LayoutKind.Sequential)]public struct P{public int X,Y;}
[StructLayout(LayoutKind.Sequential)]public struct R{public int L,T,Rt,B;}
[DllImport("user32.dll")]public static extern IntPtr WindowFromPoint(P p);
[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out R r);
[DllImport("user32.dll")]public static extern bool PrintWindow(IntPtr h,IntPtr dc,uint f);
[DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);}
'@
[void][W]::SetProcessDPIAware()
$script:fail=0
function Check($n,$ok,$x=''){ if(-not $ok){$script:fail++}; "$(if($ok){'PASS'}else{'FAIL'}) $n $x" }
$port=Get-Random -Min 20000 -Max 40000; $key=[guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N')
$o='t3code://app'; $base="http://127.0.0.1:$port"
function Call($m,$p,$b=$null,$h=@{Origin=$o;'X-Card-Key'=$key}){ try{ $a=@{Uri="$base$p";Method=$m;Headers=$h;UseBasicParsing=$true;TimeoutSec=15}; if($b){$a.Body=[Text.Encoding]::UTF8.GetBytes($b);$a.ContentType='application/json'}; $r=Invoke-WebRequest @a; @{s=[int]$r.StatusCode;b=[Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())} }catch{ if($_.Exception.Response){@{s=[int]$_.Exception.Response.StatusCode}}else{@{s=0;b="$_"}} } }
function Start-Card($env2){ $i=New-Object Diagnostics.ProcessStartInfo $Exe; $i.UseShellExecute=$false; foreach($k in $env2.Keys){$i.EnvironmentVariables[$k]=[string]$env2[$k]}; [Diagnostics.Process]::Start($i) }
$good=@{T3_CARD_PORT=$port;T3_CARD_KEY=$key;T3_CARD_ORIGIN=$o;T3_CARD_GUARD_MS=2500}
$bad=Start-Card @{T3_CARD_PORT=$port;T3_CARD_KEY='short';T3_CARD_ORIGIN=$o}; [void]$bad.WaitForExit(5000); Check 'refuses to run with a weak key' ($bad.HasExited -and $bad.ExitCode -eq 2)
$sw=[Diagnostics.Stopwatch]::StartNew(); $p=Start-Card $good
do{Start-Sleep -Milliseconds 40;$r=Call POST /card 'null'}until($r.s -eq 200 -or $sw.Elapsed.TotalSeconds -gt 8); Check 'starts' ($r.s -eq 200) "$($sw.ElapsedMilliseconds) ms"
Start-Sleep 1; $p.Refresh(); "MEM idle, before any card: private $([math]::Round($p.PrivateMemorySize64/1MB)) MB, working set $([math]::Round($p.WorkingSet64/1MB)) MB"
Check 'wrong key refused' ((Call POST /card 'null' @{Origin=$o;'X-Card-Key'=('x'*64)}).s -eq 401)
Check 'other website refused' ((Call POST /card 'null' @{Origin='https://example.com';'X-Card-Key'=$key}).s -eq 403)
Check 'no origin refused' ((Call POST /card 'null' @{'X-Card-Key'=$key}).s -eq 403)
Check 'listens on this computer only' (-not (Get-NetTCPConnection -LocalPort $port -State Listen -EA SilentlyContinue | ?{$_.LocalAddress -ne '127.0.0.1'})) (Get-NetTCPConnection -LocalPort $port -State Listen).LocalAddress
$words='"words":{"more":"More options","did":"What it did","hideDid":"Hide what it did","open":"Open chat","later":"Remind me in 10 minutes","dismiss":"Dismiss","previous":"Previous","next":"Next","answer":"Type your own answer","send":"Send"}'
$at=[DateTimeOffset]::UtcNow.AddMinutes(-3).ToUnixTimeMilliseconds()
$card='{"id":"c1","status":"Needs approval","at":'+$at+',"who":"my-app \u00b7 Fix login redirect","ask":"Run this command?","code":"git push origin feature/login","did":"Fixed the redirect loop. The session check ran before the cookie was written, so I moved it after. All 42 login tests pass.","typed":false,"position":"1 / 3","actions":[{"id":"accept","label":"Approve","kind":"primary"},{"id":"decline","label":"Decline"},{"id":"acceptForSession","label":"Always allow this session","kind":"more"},{"id":"cancel","label":"Cancel","kind":"more"}],'+$words+'}'
$question='{"id":"c2","status":"Has a question","at":'+$at+',"who":"shop \u00b7 Add billing page","ask":"What should happen to old invoices?","did":"Built the billing page.","typed":true,"position":"2 / 3","actions":[{"id":"option-0","label":"Keep both","detail":"Old invoices stay readable next to the new ones","kind":"option"},{"id":"option-1","label":"Move them over","detail":"Convert old invoices to the new format","kind":"option"}],"colors":{"bg":"#ffffff","fg":"#18181b","muted":"#71717a","line":"#e4e4e7","box":"#f4f4f5","primary":"#1d4ed8","onPrimary":"#ffffff","status":"#b45309","bad":"javascript:1"},'+$words+'}'
function Save-Card($name){ if(-not $Shots){return}; Start-Sleep -Milliseconds 300; $h=[IntPtr](Get-Card).Current.NativeWindowHandle; $q=New-Object W+R; [void][W]::GetWindowRect($h,[ref]$q); $bmp=New-Object Drawing.Bitmap ($q.Rt-$q.L),($q.B-$q.T);$g=[Drawing.Graphics]::FromImage($bmp);$dc=$g.GetHdc();[void][W]::PrintWindow($h,$dc,2);$g.ReleaseHdc($dc);$bmp.Save("$Shots\$name.png") }
function Find($w,$n){ $w.FindFirst('Descendants',(New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty),$n)) }
function Get-Card { $c=New-Object Windows.Automation.AndCondition (New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ClassNameProperty),'Window'),(New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ProcessIdProperty),$p.Id); [Windows.Automation.AutomationElement]::RootElement.FindFirst('Children',$c) }
function Press($w,$n){ $c=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty),$n; $w.FindFirst('Descendants',$c).GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() }
# Judged by who holds the keyboard, because the person at the computer may switch windows meanwhile.
$took=0; $moved=@(); foreach($n in 1..20){ $x=0; $f=[W]::GetForegroundWindow(); [void](Call POST /card $card.Replace('"c1"',"`"n$n`"")); foreach($k in 1..6){ Start-Sleep -Milliseconds 40; $g=[W]::GetForegroundWindow(); [void][W]::GetWindowThreadProcessId($g,[ref]$x); if($x -eq $p.Id){$took++}; if($g -ne $f){$moved+="$n->$((Get-Process -Id $x -EA SilentlyContinue).ProcessName)"} } }
Check 'showing the card never takes the keyboard (20 times)' ($took -eq 0) "taken $took; other switches: $(($moved|select -Unique) -join ', ')"
[void](Call POST /card $card); Start-Sleep -Milliseconds 300; $w=Get-Card;  [void]$w.Current.Name
# Shown again now that the test's own click tools are loaded, so the click lands inside the guard.
[void](Call POST /card 'null'); [void](Call POST /card $card); $sw.Restart(); $w=Get-Card; Press $w 'Approve'; $ms=$sw.ElapsedMilliseconds; Start-Sleep -Milliseconds 100
Check 'click in the first half second is ignored' (($ms -lt 2300) -and ($null -ne (Get-Card))) "clicked after $ms ms"
$w=Get-Card; $h=[IntPtr]$w.Current.NativeWindowHandle; $r=New-Object W+R; [void][W]::GetWindowRect($h,[ref]$r)
# The accessibility click used here pulls focus itself; only a real mouse click can check that part.
Check 'window is marked as never taking the keyboard' (([W]::GetWindowLong($h,-20) -band 0x08000000) -ne 0)
Check 'a mouse click does not bring the card forward' ([W]::SendMessage($h,0x21,$h,[IntPtr]0x2010001).ToInt32() -eq 3)
$wa=[Windows.Forms.Screen]::PrimaryScreen.WorkingArea; Check 'top right of the screen' (([math]::Abs($r.Rt-$wa.Right) -le 2) -and ($r.T -eq $wa.Top)) "$($r.L),$($r.T) to $($r.Rt),$($r.B)"
$pt=New-Object W+P; $pt.X=[int](($r.L+$r.Rt)/2); $pt.Y=[int](($r.T+$r.B)/2); $own=0; [void][W]::GetWindowThreadProcessId([W]::WindowFromPoint($pt),[ref]$own); Check 'on top of the app behind it' ($own -eq $p.Id)
Press $w 'What it did'; Press $w 'More options'; Start-Sleep -Milliseconds 400; $w=Get-Card
Save-Card approval
Check 'shows how long it has waited' ($null -ne (Find $w '3m'))
$p.Refresh(); "MEM card open: private $([math]::Round($p.PrivateMemorySize64/1MB)) MB, working set $([math]::Round($p.WorkingSet64/1MB)) MB"
Start-Sleep -Milliseconds 2600; Press $w 'Approve'; $e=Call GET /events; Check 'click reaches T3' ($e.b -eq '{"card":"c1","action":"accept","text":null}') $e.b
Check 'card closes after a click' ($null -eq (Get-Card))
[void](Call POST /card $card); $h1=(Get-Card).Current.NativeWindowHandle; [void](Call POST /card $card.Replace('1 / 3','1 / 4')); $w=Get-Card
Check 'a new arrival only changes the count' (($w.Current.NativeWindowHandle -eq $h1) -and ($null -ne (Find $w '1 / 4')))
Press $w 'Next'; $e=Call GET /events; Check 'paging reports without closing' (($e.b -eq '{"card":"c1","action":"next","text":null}') -and ($null -ne (Get-Card))) $e.b
[void](Call POST /card $question); $w=Get-Card; Save-Card question-light
$c=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty),([Windows.Automation.ControlType]::Edit); $box=$w.FindFirst('Descendants',$c)
Check 'Send waits for text' (-not (Find $w 'Send').Current.IsEnabled)
$q="Archive them, `"please`" $([char]0xE9)"; $box.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue($q); Start-Sleep -Milliseconds 2700
Press $w 'Send'; $e=Call GET /events; Check 'typed answer arrives as typed' (($e.b|ConvertFrom-Json).text -eq $q) $e.b
[void](Call POST /card $question); Start-Sleep -Milliseconds 2700; Press (Get-Card) 'Move them over'; $e=Call GET /events; Check 'choosing an option reaches T3' ($e.b -eq '{"card":"c2","action":"option-1","text":null}') $e.b
[void](Call POST /card $card); $sw.Restart(); while((Get-Card) -and $sw.Elapsed.TotalSeconds -lt 12){Start-Sleep -Milliseconds 200}; Check 'card leaves the screen when T3 stops listening' (($null -eq (Get-Card)) -and -not $p.HasExited) "$([math]::Round($sw.Elapsed.TotalSeconds,1)) s"
$p.Refresh(); $cpu=$p.TotalProcessorTime; Start-Sleep 3; $p.Refresh(); "CPU over 3 idle seconds: $([math]::Round(($p.TotalProcessorTime-$cpu).TotalMilliseconds)) ms"
"MEM idle, after a card: private $([math]::Round($p.PrivateMemorySize64/1MB)) MB, working set $([math]::Round($p.WorkingSet64/1MB)) MB"
[void](Call POST /quit '{}'); Check 'switch off ends the program' ($p.WaitForExit(4000)) 
$p=Start-Card $good; $sw.Restart(); Check 'ends by itself when T3 goes away' ($p.WaitForExit(30000)) "$([math]::Round($sw.Elapsed.TotalSeconds)) s"
"processes left: $(@(Get-Process NeedsYou -EA SilentlyContinue).Count); failures: $script:fail"
exit $script:fail
