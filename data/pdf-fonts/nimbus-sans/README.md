# Nimbus Sans

The Regular, Bold, Italic, and Bold Italic font programs come from the [Artifex URW Base 35 release 20200910](https://github.com/ArtifexSoftware/urw-base35-fonts/tree/20200910/fonts). See LICENSE for the PDF embedding exception and COPYING for the full license.

The PFB files wrap the upstream Type 1 program in standard ASCII, binary, and ASCII PFB segments without changing the outlines. The TFM metrics are generated from the corresponding upstream AFM files with the Latin Modern T1 encoding.

    afm2tfm NimbusSans-Regular.afm -T lm-ec.enc NimbusSans-Regular.tfm

The same command applies to the other three faces. The TeX installation supplies lm-ec.enc with Latin Modern.
