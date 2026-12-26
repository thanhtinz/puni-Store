param([string]$StorePage=(Join-Path $PSScriptRoot 'Puni.html'),[string]$ReportPath='')
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationFramework
$nodeExe=(Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$StorePage=(Resolve-Path -LiteralPath $StorePage).Path
$script:child=$null
$script:reading=$null
$script:localUrl=$null
function Write-PuniNotice([string]$State,[int]$Matched=0,[int]$Total=0,[int]$Verified=0,[int]$Groups=0,[int]$Port=0){
 if($ReportPath){[IO.File]::WriteAllText($ReportPath,("$State $Matched $Total $Verified $Groups $Port"))}
}
[xml]$markup=@'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" Title="Puni Store · Kết nối Decor" Width="524" SizeToContent="Height" WindowStartupLocation="CenterScreen" ResizeMode="CanMinimize" Background="#FAF9FE" FontFamily="Segoe UI" Topmost="True">
<StackPanel Margin="30,25">
<TextBlock Foreground="#693AC4" FontWeight="Bold" FontSize="14">PUNI STORE    /    DECOR</TextBlock>
<TextBlock Margin="0,12,0,7" Foreground="#211A33" FontWeight="Bold" FontSize="24">Kết nối CheapCord</TextBlock>
<TextBlock Foreground="#554C67" TextWrapping="Wrap" FontSize="14">Chỉ đọc danh mục và đối chiếu sản phẩm. Không đặt đơn, không sử dụng số dư.</TextBlock>
<TextBlock Margin="0,20,0,7" Foreground="#211A33" FontWeight="SemiBold" FontSize="14">Khóa API đại lý có quyền đọc</TextBlock>
<PasswordBox Name="Entry" Height="44" FontSize="17" VerticalContentAlignment="Center" Padding="10,0" BorderBrush="#916FD6" MaxLength="512" />
<TextBlock Foreground="#696079" TextWrapping="Wrap" FontSize="13" Margin="0,8,0,16">Khóa chỉ dùng cho phiên này, gửi đến api.cheapcord.com qua HTTPS. Đóng cửa sổ để kết thúc phiên.</TextBlock>
<CheckBox Name="MakeReview" FontSize="14" Foreground="#352755" Margin="0,0,0,14">Lưu bảng đối chiếu riêng bên cạnh Puni.html</CheckBox>
<Border Background="#F1ECFE" CornerRadius="10" Padding="13"><TextBlock Name="Note" Foreground="#4A3281" TextWrapping="Wrap" FontSize="14">Nhập khóa vào ô ẩn rồi chọn Kết nối. Không gửi khóa trong cuộc trò chuyện.</TextBlock></Border>
<StackPanel Orientation="Horizontal" HorizontalAlignment="Right" Margin="0,23,0,2">
<Button Name="Cancel" Width="100" Height="40" Margin="0,0,10,0" BorderThickness="0" FontSize="14" Background="#EEEAF6">Đóng</Button>
<Button Name="Review" Width="136" Height="40" Margin="0,0,10,0" Visibility="Collapsed" BorderThickness="0" FontSize="14" Background="#EEEAF6">Xem đối chiếu</Button>
<Button Name="Go" Width="175" Height="40" IsDefault="True" Background="#6838CB" BorderThickness="0" Foreground="White" FontSize="14" FontWeight="SemiBold">Kết nối</Button>
</StackPanel></StackPanel>
</Window>
'@
$window=[Windows.Markup.XamlReader]::Load([Xml.XmlNodeReader]::new($markup))
$entry=$window.FindName('Entry')
$note=$window.FindName('Note')
$go=$window.FindName('Go')
$makeReview=$window.FindName('MakeReview')
$review=$window.FindName('Review')
$script:reviewFile=$null
$review.Add_Click({
 if($script:reviewFile -and [IO.File]::Exists($script:reviewFile)){Start-Process -FilePath $script:reviewFile}
 else{$note.Text='Không tìm thấy bảng đối chiếu đã lưu.'}
})
$timer=[Windows.Threading.DispatcherTimer]::new()
$timer.Interval=[TimeSpan]::FromMilliseconds(250)
function Stop-PuniDecorSession {
 $timer.Stop()
 $script:reviewFile=$null
 $review.Visibility='Collapsed'
 $makeReview.IsEnabled=$true
 if($script:child){
  try{if(-not $script:child.HasExited){$script:child.Kill()}}catch{}
  $script:child.Dispose()
 }
 $script:child=$null
 $script:reading=$null
 $script:localUrl=$null
}
function Show-PuniConnectFailure([string]$reason){
 Stop-PuniDecorSession
 $message=switch($reason){
  'unauthorized' {'Khóa không được chấp nhận. Kiểm tra lại khóa hoặc thời hạn sử dụng.'}
  'denied' {'Tài khoản cần quyền đại lý, quyền đọc và IP được phép truy cập.'}
  'limited' {'Đã đạt giới hạn truy cập. Vui lòng thử lại sau ít phút.'}
  'network' {'Không kết nối được máy chủ. Hãy kiểm tra mạng và thử lại.'}
  'format' {'Vui lòng nhập riêng khóa API CheapCord, không thêm chữ Bearer.'}
  'unmatched' {'Đã đọc danh mục nhưng chưa có mẫu nào khớp với Puni.'}
  'schema' {'Dữ liệu trả về chưa khớp. Chưa bật kết nối bán hàng.'}
  default {$reason='error';'Chưa kết nối được. Kiểm tra lại cấu hình ứng dụng.'}
 }
 $note.Text=$message
 $entry.Clear()
 $entry.IsEnabled=$true
 $go.IsEnabled=$true
 $go.Content='Thử lại'
 [void]$entry.Focus()
 Write-PuniNotice $reason
}
$timer.Add_Tick({
 try{
  if($null -ne $script:localUrl){
   if($script:child.HasExited){Show-PuniConnectFailure 'error'}
   return
  }
  if(-not $script:reading.IsCompleted){return}
  $reply=$script:reading.GetAwaiter().GetResult() | ConvertFrom-Json
  if($reply.status -notin @('ready','partial')){Show-PuniConnectFailure $reply.status;return}
  $port=[int]$reply.port
  if($port -lt 1 -or $port -gt 65535){throw 'Invalid port'}
  $script:localUrl="http://127.0.0.1:$port/#catalog"
  $note.Text="Đã kết nối. Khớp $([int]$reply.matched) trong $([int]$reply.total) mẫu. Đã kiểm tra chi tiết $([int]$reply.verified)/$([int]$reply.groups) nhóm. Giữ cửa sổ này mở khi dùng Puni."
  if($makeReview.IsChecked){
   if($reply.status -eq 'ready' -and $reply.report -cmatch '^Puni-Decor-Review-[0-9a-f]{8}\.html$'){
    $script:reviewFile=Join-Path ([IO.Path]::GetDirectoryName($StorePage)) $reply.report
    $review.Visibility='Visible'
   }elseif($reply.status -eq 'partial'){$note.Text+=' Chưa đủ nhóm để tạo bảng đối chiếu.'}
   else{$note.Text+=' Không lưu được bảng. Hãy kiểm tra quyền ghi thư mục.'}
  }
  $go.Content='Mở Decor'
  $go.IsEnabled=$true
  $entry.IsEnabled=$false
  Write-PuniNotice $reply.status $reply.matched $reply.total $reply.verified $reply.groups $port
 }catch{Show-PuniConnectFailure 'error'}
})
$go.Add_Click({
 if($script:localUrl){Start-Process -FilePath $script:localUrl;return}
 if(-not $entry.SecurePassword.Length){[void]$entry.Focus();return}
 $go.IsEnabled=$false
 $makeReview.IsEnabled=$false
 $go.Content='Đang kết nối…'
 $entry.IsEnabled=$false
 $note.Text='Đang đối chiếu mã sản phẩm và loại Decor. Vui lòng giữ cửa sổ mở.'
 try{
  $info=[Diagnostics.ProcessStartInfo]::new()
  $info.FileName=$nodeExe
  $info.WorkingDirectory=$PSScriptRoot
  $info.Arguments='decor-connect.cjs "'+$StorePage+'"'
  if($makeReview.IsChecked){$info.Arguments+=' --review'}
  $info.UseShellExecute=$false
  $info.CreateNoWindow=$true
  $info.RedirectStandardInput=$true
  $info.RedirectStandardOutput=$true
  $info.RedirectStandardError=$true
  foreach($name in @('NODE_OPTIONS','NODE_DEBUG','NODE_EXTRA_CA_CERTS','NODE_TLS_REJECT_UNAUTHORIZED','NODE_PATH','SSLKEYLOGFILE')){$info.EnvironmentVariables.Remove($name)}
  $script:child=[Diagnostics.Process]::Start($info)
  $script:reading=$script:child.StandardOutput.ReadLineAsync()
  $secret=$entry.SecurePassword
  $entry.Clear()
  $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
  try{
   $pipe=$script:child.StandardInput.BaseStream
   for($i=0;$i -lt $secret.Length;$i++){
    $b=[Runtime.InteropServices.Marshal]::ReadInt16($ptr,2*$i)
    if($b -lt 32 -or $b -gt 126){throw 'Invalid input'}
    $pipe.WriteByte([byte]$b)
   }
   $pipe.Flush()
   $script:child.StandardInput.Close()
  }finally{
   [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
   $secret.Dispose()
   $b=0
  }
  Write-PuniNotice 'checking'
  $timer.Start()
 }catch{Show-PuniConnectFailure 'error'}
})
$window.FindName('Cancel').Add_Click({$window.Close()})
$window.Add_ContentRendered({$window.Topmost=$false;[void]$window.Activate();[void]$entry.Focus();Write-PuniNotice 'waiting'})
$window.Add_Closed({$entry.Clear();Stop-PuniDecorSession;Write-PuniNotice 'closed'})
[void]$window.ShowDialog()
