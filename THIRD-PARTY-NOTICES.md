# Third-party notices

## Meerkat

Parts of this repository are derived from Meerkat (https://github.com/dominique-boerner/meerkat):

- `.github/workflows/release.yml`: the release workflow of Meerkat's plugin template, with the path of the
  project changed and the folder `laborkarte` checked when packing
- `tests/Meerkat.Plugins.SystemLandscape.Tests/Headless.cs`: adapted from the headless test helper of
  Meerkat's view tests
- `.editorconfig`: taken from Meerkat, with the line ending changed.

Meerkat is under the MIT licence:

```
MIT License

Copyright (c) 2026 Meerkat contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Moonlight plugin

The files in `Meerkat.Plugins.SystemLandscape/Cinema` that move the window of a stream (`IWindowServer.cs`,
`XcbWindowServer.cs`, `StreamPicture.cs`, `StreamWindowFinder.cs`, `ProcessTree.cs`) are adapted from the Moonlight
plugin for Meerkat by the same author, under the MIT licence.

## Laborkarte

The folder `laborkarte` is part of this project and under the licence in `laborkarte/LICENSE`. It uses the Python
standard library only; its web page loads no external libraries or fonts.

## NuGet packages

None of their code is part of this repository; the build downloads them. The plugin is built against the first
four, which Meerkat brings; the others are used by the tests only.

| Package | Version | Licence | Copyright holder |
|---|---|---|---|
| DominiqueBoerner.Meerkat.Abstractions, DominiqueBoerner.Meerkat.Ssh | 2.1.0 | MIT | Meerkat contributors |
| Avalonia | 12.2.1 | MIT | The AvaloniaUI Project |
| CommunityToolkit.Mvvm | 8.4.2 | MIT | .NET Foundation and Contributors |
| Avalonia.Headless, Avalonia.Skia | 12.2.1 | MIT | The AvaloniaUI Project |
| Microsoft.Extensions.DependencyInjection | 10.0.15 | MIT | Microsoft |
| Microsoft.NET.Test.Sdk | 18.12.0 | MIT | Microsoft |
| xunit | 2.9.3 | Apache-2.0 | .NET Foundation |
| xunit.runner.visualstudio | 4.0.1 | Apache-2.0 | .NET Foundation |

## Bundled code

`laborkarte/web/vendor/three.module.min.js` is three.js r170, copied unchanged and served by the Laborkarte for its
3D view in the browser (the plugin itself does not use it).

| Component | Version | Licence | Copyright holder |
|---|---|---|---|
| three.js | r170 | MIT | 2010-2024 Three.js Authors |

## Pictures of Earth and Moon

The maps in `laborkarte/web/erde/` come from NASA (Blue Marble Next Generation and Black Marble 2016, NASA Earth
Observatory; CGI Moon Kit, NASA Scientific Visualization Studio). They are in the public domain; NASA asks to be named
as the source. Details are in `laborkarte/web/erde/CREDITS.md`. NASA does not endorse this project.

## Logos in the 3D view

The outlines of the service logos in `laborkarte/web/c3logo.js` (Anthropic, Bluetooth, BorgBackup, Claude, Cloudflare,
Debian, Discord, Docker, GitHub, GitLab, Hetzner, Joplin, Mailgun, Raspberry Pi, Signal, Trivy) are taken from
[Simple Icons](https://github.com/simple-icons/simple-icons) 16.42.0, whose icons are released under CC0 1.0. The sign
`relay` is our own. All names and logos are trademarks of their owners; showing one next to a service of yours says only
which software that is. None of the owners is affiliated with or endorses this project.
