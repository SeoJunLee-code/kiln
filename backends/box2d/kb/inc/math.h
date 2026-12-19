#pragma once
#define isinf(x) __builtin_isinf(x)
#define isnan(x) __builtin_isnan(x)
#define isfinite(x) __builtin_isfinite(x)
#define INFINITY __builtin_inff()
#define NAN __builtin_nanf("")
static inline float sqrtf(float x){return __builtin_sqrtf(x);}
static inline float floorf(float x){return __builtin_floorf(x);}
static inline float ceilf(float x){return __builtin_ceilf(x);}
static inline float fabsf(float x){return __builtin_fabsf(x);}
static inline float fminf(float a,float b){return __builtin_fminf(a,b);}
static inline float fmaxf(float a,float b){return __builtin_fmaxf(a,b);}
static inline double sqrt(double x){return __builtin_sqrt(x);}
static inline double floor(double x){return __builtin_floor(x);}
static inline double fabs(double x){return __builtin_fabs(x);}
float sinf(float); float cosf(float); float atan2f(float, float); float tanf(float); float acosf(float); float expf(float); float powf(float,float);
double sin(double); double cos(double); double atan2(double,double);
