#!/bin/bash
# Builds NeedsYou.exe with the C# compiler that ships with Windows. Usage: build.sh <output folder>
set -e
cd "$(dirname "$0")"
F=C:/Windows/Microsoft.NET/Framework64/v4.0.30319
OUT=$(cygpath -w "${1:?output folder}")
mkdir -p "$1"
MSYS_NO_PATHCONV=1 $F/csc.exe /nologo /target:winexe /optimize+ /warnaserror+ "/out:$OUT\\NeedsYou.exe" /lib:$F/WPF /r:WindowsBase.dll /r:PresentationCore.dll /r:PresentationFramework.dll /r:$F/System.Xaml.dll /r:UIAutomationTypes.dll /r:UIAutomationProvider.dll /r:System.Web.Extensions.dll NeedsYou.cs
